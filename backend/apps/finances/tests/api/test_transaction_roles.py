"""Lançar e editar transações e mensalidades por cargo na clínica (dados fictícios).

Quem decide é o vínculo na organização; o papel da conta (``User.role``) não interfere.
"""

from __future__ import annotations

from datetime import date, time, timedelta

import pytest
from django.utils import timezone

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.finances.exceptions import FinancialOwnershipError
from apps.finances.models import FinancialTransaction, FiscalDocument, MonthlySubscription
from apps.finances.services import create_financial_transaction, update_monthly_subscription
from apps.finances.services.receipts import issue_receipt
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment
from apps.users.models import PracticeSettings, User

pytestmark = pytest.mark.django_db

Role = OrganizationMembership.Role
URL = "/api/v1/finances/"
# Quem alcança o financeiro inteiro. O financeiro entra com os dois papéis de conta que existem.
FULL_SCOPE = ["owner", "admin", "finance", "finance_secretary"]


def build_clinic(slug):
    owner = make_user(f"dona.{slug}@example.test", "Dona Fictícia")
    org = make_organization(owner, slug)
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    people = {"org": org, "owner": owner}
    for name, role in (
        ("admin", Role.ADMIN),
        ("therapist", Role.THERAPIST),
        ("colleague", Role.THERAPIST),
        ("finance", Role.FINANCE),
        ("finance_secretary", Role.FINANCE),
    ):
        user = make_user(f"{name}.{slug}@example.test", f"Pessoa {name}")
        if name == "finance_secretary":
            User.objects.filter(pk=user.pk).update(role=User.Role.SECRETARY)
            user.refresh_from_db()
        add_member(org, user, role, default=True)
        people[name] = user
    people["patient"] = make_patient(org, people["therapist"])
    people["colleague_patient"] = make_patient(org, people["colleague"], cpf="111.444.777-35")
    return people


@pytest.fixture
def clinic():
    return build_clinic("lancamentos")


@pytest.fixture
def other_clinic():
    return build_clinic("vizinha")


def api(clinic, who):
    return client_for(clinic[who], clinic["org"])


def income(**extra):
    return {"transaction_type": "income", "category": "session", "amount": "150.00", **extra}


def expense(**extra):
    return {"transaction_type": "expense", "category": "rent", "amount": "900.00", **extra}


def appointment(clinic, *, therapist, patient):
    start = timezone.now() + timedelta(days=1)
    return Appointment.objects.create(
        organization=clinic["org"],
        therapist=clinic[therapist],
        patient=clinic[patient],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=150,
    )


def charge(clinic, *, therapist="therapist", patient="patient", **extra):
    return FinancialTransaction.objects.create(
        organization=clinic["org"],
        therapist=clinic[therapist],
        patient=clinic[patient] if patient else None,
        amount=150,
        **extra,
    )


def edit(clinic, who, item, **payload):
    return api(clinic, who).patch(f"{URL}{item.pk}/", payload, format="json")


# Criação -----------------------------------------------------------------


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_income_belongs_to_the_patients_therapist(clinic, who):
    response = api(clinic, who).post(URL, income(patient=clinic["patient"].pk), format="json")

    assert response.status_code == 201, response.data
    created = FinancialTransaction.objects.get(pk=response.data["id"])
    assert (created.organization, created.therapist) == (clinic["org"], clinic["therapist"])


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_income_of_a_session_belongs_to_who_attended(clinic, who):
    session = appointment(clinic, therapist="colleague", patient="patient")

    response = api(clinic, who).post(
        URL, income(patient=clinic["patient"].pk, appointment=session.pk), format="json"
    )

    assert response.status_code == 201, response.data
    assert FinancialTransaction.objects.get(pk=response.data["id"]).therapist == clinic["colleague"]


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_expense_without_patient_belongs_to_the_owner(clinic, who):
    response = api(clinic, who).post(URL, expense(), format="json")

    assert response.status_code == 201, response.data
    assert FinancialTransaction.objects.get(pk=response.data["id"]).therapist == clinic["owner"]


def test_expense_without_an_active_owner_is_refused(clinic):
    OrganizationMembership.objects.filter(user=clinic["owner"]).update(
        status=OrganizationMembership.Status.SUSPENDED
    )

    response = api(clinic, "finance").post(URL, expense(), format="json")

    assert response.status_code == 400
    assert not FinancialTransaction.objects.exists()


def test_therapist_expense_stays_with_the_therapist(clinic):
    response = api(clinic, "therapist").post(URL, expense(), format="json")

    assert response.status_code == 201, response.data
    assert FinancialTransaction.objects.get(pk=response.data["id"]).therapist == clinic["therapist"]


def test_membership_limits_the_therapist_whatever_the_account_role(clinic):
    User.objects.filter(pk=clinic["therapist"].pk).update(role=User.Role.SECRETARY)
    clinic["therapist"].refresh_from_db()

    own = api(clinic, "therapist").post(URL, income(patient=clinic["patient"].pk), format="json")
    foreign = api(clinic, "therapist").post(URL, income(patient=clinic["colleague_patient"].pk), format="json")

    assert own.status_code == 201, own.data
    assert foreign.status_code == 400
    assert "patient" in foreign.data["error"]["details"]


def test_therapist_cannot_charge_a_colleagues_session(clinic):
    session = appointment(clinic, therapist="colleague", patient="patient")

    response = api(clinic, "therapist").post(
        URL, income(patient=clinic["patient"].pk, appointment=session.pk), format="json"
    )

    assert response.status_code == 400
    assert "appointment" in response.data["error"]["details"]


# Edição ------------------------------------------------------------------


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_editing_keeps_the_responsible(clinic, who):
    item = charge(clinic)

    response = edit(clinic, who, item, description="Revisado", patient=clinic["patient"].pk)

    assert response.status_code == 200, response.data
    item.refresh_from_db()
    assert (item.description, item.therapist) == ("Revisado", clinic["therapist"])


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_editing_a_charge_whose_patient_changed_therapist_keeps_history(clinic, who):
    item = charge(clinic, therapist="colleague")

    response = edit(clinic, who, item, description="Revisado", patient=clinic["patient"].pk)

    assert response.status_code == 200, response.data
    item.refresh_from_db()
    assert item.therapist == clinic["colleague"]


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_changing_the_patient_moves_the_responsible(clinic, who):
    item = charge(clinic)

    response = edit(clinic, who, item, patient=clinic["colleague_patient"].pk)

    assert response.status_code == 200, response.data
    item.refresh_from_db()
    assert (item.patient, item.therapist) == (clinic["colleague_patient"], clinic["colleague"])


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_editing_an_expense_without_patient(clinic, who):
    item = charge(clinic, therapist="therapist", patient=None, transaction_type="expense", category="rent")

    response = edit(clinic, who, item, amount="950.00")

    assert response.status_code == 200, response.data
    item.refresh_from_db()
    assert (str(item.amount), item.therapist) == ("950.00", clinic["therapist"])


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_clearing_patient_and_session_hands_the_charge_to_the_owner(clinic, who):
    session = appointment(clinic, therapist="therapist", patient="patient")
    item = charge(clinic, appointment=session)

    response = edit(clinic, who, item, patient=None, appointment=None)

    assert response.status_code == 200, response.data
    item.refresh_from_db()
    assert (item.patient, item.appointment, item.therapist) == (None, None, clinic["owner"])


@pytest.mark.parametrize("proof", ["receipt", "fiscal"])
def test_issued_document_locks_the_responsible(clinic, proof):
    """Recibo e documento fiscal saem no nome do profissional: ele não muda depois."""

    item = charge(clinic, payment_status="paid", paid_amount=150, paid_at=timezone.now())
    if proof == "receipt":
        PracticeSettings.objects.update_or_create(user=clinic["therapist"], defaults={"document": "39053344705"})
        issue_receipt(financial_transaction=item)
    else:
        FiscalDocument.objects.create(
            organization=clinic["org"],
            transaction=item,
            kind=FiscalDocument.Kind.RECEITA_SAUDE,
            issued_on=timezone.localdate(),
            amount=150,
        )

    moved = edit(clinic, "owner", item, patient=clinic["colleague_patient"].pk)
    described = edit(clinic, "owner", item, description="Revisado")

    assert moved.status_code == 400
    assert described.status_code == 200, described.data
    item.refresh_from_db()
    assert (item.patient, item.therapist) == (clinic["patient"], clinic["therapist"])


def test_therapist_cannot_move_a_charge_to_a_colleagues_patient(clinic):
    item = charge(clinic)

    response = edit(clinic, "therapist", item, patient=clinic["colleague_patient"].pk)

    assert response.status_code == 400
    item.refresh_from_db()
    assert (item.patient, item.therapist) == (clinic["patient"], clinic["therapist"])


def test_therapist_does_not_reach_a_colleagues_charge(clinic):
    item = charge(clinic, therapist="colleague", patient="colleague_patient")

    assert edit(clinic, "therapist", item, description="x").status_code == 404


# Entre clínicas ----------------------------------------------------------


@pytest.mark.parametrize("who", [*FULL_SCOPE, "therapist"])
def test_another_clinics_records_are_out_of_reach(clinic, other_clinic, who):
    foreign_session = appointment(other_clinic, therapist="therapist", patient="patient")
    foreign_charge = charge(other_clinic)
    own_charge = charge(clinic)
    client = api(clinic, who)

    for payload in (income(patient=other_clinic["patient"].pk), income(appointment=foreign_session.pk)):
        assert client.post(URL, payload, format="json").status_code == 400
    assert edit(clinic, who, own_charge, patient=other_clinic["patient"].pk).status_code == 400
    assert edit(clinic, who, foreign_charge, description="x").status_code == 404
    # Sem vínculo, a clínica nem existe para quem pede.
    assert client_for(clinic[who], other_clinic["org"]).post(URL, expense(), format="json").status_code == 404
    assert FinancialTransaction.objects.count() == 2


def test_scope_is_the_one_held_in_the_active_clinic(clinic, other_clinic):
    """Dona de uma clínica continua só terapeuta na outra."""

    add_member(other_clinic["org"], clinic["owner"], Role.THERAPIST)
    client = client_for(clinic["owner"], other_clinic["org"])

    refused = client.post(URL, income(patient=other_clinic["patient"].pk), format="json")
    own = client.post(URL, expense(), format="json")

    assert refused.status_code == 400
    assert own.status_code == 201, own.data
    created = FinancialTransaction.objects.get()
    assert (created.organization, created.therapist) == (other_clinic["org"], clinic["owner"])


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_service_refuses_another_clinics_patient(clinic, other_clinic, who):
    """O serializer já filtra; o serviço confere de novo."""

    with pytest.raises(FinancialOwnershipError):
        create_financial_transaction(
            actor=clinic[who],
            organization=clinic["org"],
            validated_data=income(patient=other_clinic["patient"]),
        )


# Mensalidades ------------------------------------------------------------


def subscription_data(**extra):
    return {
        "weekday": 0,
        "appointment_time": time(9, 0),
        "first_appointment_date": date(2026, 7, 6),
        "monthly_amount": "600.00",
        "due_day": 5,
        "first_due_date": date(2026, 7, 5),
        **extra,
    }


def subscription(clinic, *, therapist="therapist", patient="patient"):
    return MonthlySubscription.objects.create(
        organization=clinic["org"],
        therapist=clinic[therapist],
        patient=clinic[patient],
        **subscription_data(),
    )


def change_status(clinic, who, item):
    return api(clinic, who).post(f"{URL}subscriptions/{item.pk}/status/", {"status": "paused"}, format="json")


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_subscription_belongs_to_the_patients_therapist(clinic, who):
    payload = subscription_data(patient=clinic["patient"].pk)

    response = api(clinic, who).post(f"{URL}subscriptions/", payload, format="json")

    assert response.status_code == 201, response.data
    created = MonthlySubscription.objects.get(pk=response.data["id"])
    assert (created.organization, created.therapist) == (clinic["org"], clinic["therapist"])
    assert created.charges.get().therapist == clinic["therapist"]


@pytest.mark.parametrize("who", [*FULL_SCOPE, "therapist"])
def test_changing_the_status_of_a_subscription(clinic, who):
    item = subscription(clinic)

    response = change_status(clinic, who, item)

    assert response.status_code == 200, response.data
    item.refresh_from_db()
    assert (item.status, item.therapist) == ("paused", clinic["therapist"])


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_editing_a_subscription_keeps_the_responsible(clinic, who):
    item = subscription(clinic)

    update_monthly_subscription(
        actor=clinic[who], organization=clinic["org"], monthly_subscription=item, validated_data={"notes": "Revisado"}
    )

    item.refresh_from_db()
    assert (item.notes, item.therapist) == ("Revisado", clinic["therapist"])


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_subscription_does_not_move_to_another_therapists_patient(clinic, who):
    """As cobranças já emitidas são do profissional anterior."""

    item = subscription(clinic)

    with pytest.raises(FinancialOwnershipError):
        update_monthly_subscription(
            actor=clinic[who],
            organization=clinic["org"],
            monthly_subscription=item,
            validated_data={"patient": clinic["colleague_patient"]},
        )


@pytest.mark.parametrize("account_role", [User.Role.THERAPIST, User.Role.SECRETARY])
def test_therapist_only_reaches_own_subscriptions(clinic, account_role):
    User.objects.filter(pk=clinic["therapist"].pk).update(role=account_role)
    clinic["therapist"].refresh_from_db()
    foreign = subscription(clinic, therapist="colleague", patient="colleague_patient")

    created = api(clinic, "therapist").post(
        f"{URL}subscriptions/", subscription_data(patient=clinic["colleague_patient"].pk), format="json"
    )

    assert created.status_code == 400
    assert change_status(clinic, "therapist", foreign).status_code == 404


@pytest.mark.parametrize("who", [*FULL_SCOPE, "therapist"])
def test_another_clinics_subscriptions_are_out_of_reach(clinic, other_clinic, who):
    foreign = subscription(other_clinic)

    created = api(clinic, who).post(
        f"{URL}subscriptions/", subscription_data(patient=other_clinic["patient"].pk), format="json"
    )

    assert created.status_code == 400
    assert change_status(clinic, who, foreign).status_code == 404
    assert MonthlySubscription.objects.count() == 1
