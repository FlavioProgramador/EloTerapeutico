"""Gravações que travam a linha e leem uma relação opcional (dados fictícios).

O PostgreSQL recusa ``FOR UPDATE`` no lado anulável de um ``LEFT JOIN``; o SQLite
ignora a trava. Por isso estes testes só provam algo quando rodam no PostgreSQL.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, Plan, PlanPrice, Subscription
from apps.billing.services.access import SubscriptionAccessService
from apps.communications.tests.test_system_notifications import make_organization, make_patient, make_user
from apps.finances.models import FinancialTransaction
from apps.finances.services.financial_transactions import update_financial_transaction
from apps.forms.models import FormField, TherapeuticForm
from apps.forms.services.submissions import create_submission, update_submission
from apps.forms.services.therapeutic_forms import update_form
from apps.scheduling.models import Appointment, PackageSession, PatientPackage
from apps.scheduling.services.package_sessions import remove_package_session

pytestmark = pytest.mark.django_db

postgres_only = pytest.mark.skipif(
    connection.vendor != "postgresql", reason="O SQLite não emite FOR UPDATE."
)


@pytest.fixture
def clinic():
    therapist = make_user("travas@example.test", "Terapeuta Fictícia")
    organization = make_organization(therapist, "clinica-travas")
    patient = make_patient(organization, therapist)
    return {"therapist": therapist, "organization": organization, "patient": patient}


@pytest.fixture
def therapeutic_form(clinic):
    form = TherapeuticForm.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        created_by=clinic["therapist"],
        updated_by=clinic["therapist"],
        name="Formulário fictício",
    )
    FormField.objects.create(form=form, type="short_text", label="Como dorme?", order=1)
    return form


@pytest.fixture
def package_session(clinic):
    start = timezone.now() + timedelta(days=2)
    package = PatientPackage.objects.create(
        organization=clinic["organization"],
        patient=clinic["patient"],
        therapist=clinic["therapist"],
        name="Pacote fictício",
        sessions_contracted=4,
        sessions_used=1,
        total_value=600,
    )
    appointment = Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        package=package,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
    )
    return PackageSession.objects.create(
        organization=clinic["organization"],
        package=package,
        appointment=appointment,
        scheduled_for=start,
    )


def _locked_tables(queries) -> list[str]:
    """Tabela principal de cada consulta com trava, na ordem em que rodou."""

    return [
        query["sql"].split(' FROM "', 1)[1].split('"', 1)[0]
        for query in queries
        if "FOR UPDATE" in query["sql"]
    ]


@pytest.mark.parametrize("with_patient", [True, False])
def test_edit_financial_transaction(clinic, with_patient):
    charge = FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"] if with_patient else None,
        transaction_type="income",
        amount=Decimal("150.00"),
        due_date=timezone.localdate(),
    )

    updated = update_financial_transaction(
        actor=clinic["therapist"],
        financial_transaction=charge,
        validated_data={"amount": Decimal("180.00")},
    )

    updated.refresh_from_db()
    assert updated.amount == Decimal("180.00")


@pytest.mark.parametrize("with_patient", [True, False])
def test_edit_draft_submission(clinic, therapeutic_form, with_patient):
    question = therapeutic_form.fields.get()
    submission = create_submission(
        actor=clinic["therapist"],
        form=therapeutic_form,
        validated_data={"patient": clinic["patient"]} if with_patient else {},
    )

    update_submission(
        actor=clinic["therapist"],
        submission=submission,
        validated_data={"answers": [{"field": question.pk, "value": "Durmo bem"}]},
    )

    assert submission.answers.get().value == "Durmo bem"


def test_edit_form_without_source_template(clinic, therapeutic_form):
    update_form(actor=clinic["therapist"], form=therapeutic_form, validated_data={"name": "Novo nome fictício"})

    therapeutic_form.refresh_from_db()
    assert therapeutic_form.source_template is None
    assert therapeutic_form.name == "Novo nome fictício"


def test_remove_package_session_cancels_appointment(clinic, package_session):
    appointment = package_session.appointment

    package = remove_package_session(actor=clinic["therapist"], package_session=package_session)

    appointment.refresh_from_db()
    assert appointment.status == Appointment.Status.CANCELLED
    assert package.sessions_used == 0
    assert not PackageSession.objects.filter(pk=package_session.pk).exists()


def test_remove_package_session_without_appointment(clinic, package_session):
    package_session.appointment.delete()

    package = remove_package_session(actor=clinic["therapist"], package_session=package_session)

    assert package.sessions_used == 0
    assert not PackageSession.objects.filter(pk=package_session.pk).exists()


@postgres_only
def test_remove_package_session_locks_the_appointment_first(clinic, package_session):
    """O cancelamento altera a sessão da agenda; a ordem é a mesma de ``update_appointment_status``."""

    with CaptureQueriesContext(connection) as queries:
        remove_package_session(actor=clinic["therapist"], package_session=package_session)

    assert _locked_tables(queries)[:2] == [Appointment._meta.db_table, PackageSession._meta.db_table]


@postgres_only
def test_payment_activation_locks_the_order_first(clinic):
    """A ativação altera a contratação; o checkout também trava contratação e depois assinatura."""

    user = clinic["therapist"]
    plan = Plan.objects.create(name="Plano fictício", slug="plano-travas", price="99.90")
    price = PlanPrice.objects.create(
        plan=plan,
        name="Mensal",
        slug="mensal-travas",
        total_amount="99.90",
        billing_interval=PlanPrice.BillingInterval.MONTHLY,
        billing_model=PlanPrice.BillingModel.RECURRING,
    )
    order = BillingOrder.objects.create(
        user=user,
        plan=plan,
        plan_price=price,
        status=BillingOrder.Status.PENDING,
        billing_model=price.billing_model,
        billing_interval=price.billing_interval,
        currency="BRL",
        total_amount=price.total_amount,
        installment_count=1,
        installment_amount_estimate=price.total_amount,
        external_reference="pedido-travas",
        idempotency_key="pedido-travas",
    )
    subscription = Subscription.objects.create(
        user=user, plan=plan, billing_order=order, status=Subscription.Status.PENDING
    )
    payment = Payment.objects.create(
        billing_order=order,
        subscription=subscription,
        user=user,
        amount=price.total_amount,
        status=Payment.Status.CONFIRMED,
        paid_at=timezone.now(),
        gateway_payment_id="pay-travas",
    )

    with CaptureQueriesContext(connection) as queries:
        SubscriptionAccessService.activate_from_payment(subscription, payment)

    order.refresh_from_db()
    assert order.status == BillingOrder.Status.PAID
    assert _locked_tables(queries)[:3] == [
        BillingOrder._meta.db_table,
        Subscription._meta.db_table,
        Payment._meta.db_table,
    ]
