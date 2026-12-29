"""Cobrança recorrente das mensalidades (dados fictícios)."""

from __future__ import annotations

from datetime import date, time, timedelta
from decimal import Decimal

import pytest

from apps.communications.models import PublicCommunicationActionToken
from apps.communications.tests.test_system_notifications import (
    add_member,
    make_organization,
    make_patient,
    make_user,
)
from apps.finances.exceptions import FinancialOwnershipError
from apps.finances.models import FinancialTransaction, MonthlySubscription, PaymentGatewayAccount
from apps.finances.services.financial_transactions import update_financial_transaction
from apps.finances.services.monthly_subscriptions import change_monthly_subscription_status
from apps.finances.services.recurring_billing import bill_due_subscriptions
from apps.organizations.models import OrganizationMembership

pytestmark = pytest.mark.django_db

TODAY = date(2026, 11, 20)


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.mensal@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-mensal")
    patient = make_patient(organization, therapist)
    return {"therapist": therapist, "organization": organization, "patient": patient}


def _subscription(clinic, *, next_billing: date, reminder=None, status=MonthlySubscription.Status.ACTIVE, end_date=None):
    return MonthlySubscription.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        status=status,
        frequency=MonthlySubscription.Frequency.WEEKLY,
        weekday=0,
        appointment_time=time(9, 0),
        first_appointment_date=date(2026, 7, 6),
        monthly_amount=Decimal("600.00"),
        due_day=min(next_billing.day, 28),
        next_billing_date=next_billing,
        reminder_days_before=reminder,
        end_date=end_date,
    )


def _charges(subscription):
    return FinancialTransaction.objects.filter(subscription=subscription).order_by("due_date")


def test_creates_the_charge_within_lead_days_once(clinic):
    subscription = _subscription(clinic, next_billing=TODAY + timedelta(days=3))
    assert bill_due_subscriptions(today=TODAY) == 1
    charge = _charges(subscription).get()
    assert charge.due_date == TODAY + timedelta(days=3)
    assert charge.amount == Decimal("600.00")
    assert charge.category == FinancialTransaction.Category.SUBSCRIPTION
    subscription.refresh_from_db()
    assert subscription.next_billing_date == date(2026, 12, 23)

    # Rodar de novo no mesmo dia não duplica.
    assert bill_due_subscriptions(today=TODAY) == 0
    assert _charges(subscription).count() == 1


def test_waits_until_the_lead_window(clinic):
    far = _subscription(clinic, next_billing=TODAY + timedelta(days=10))
    early = _subscription(clinic, next_billing=TODAY + timedelta(days=10), reminder=10)
    assert bill_due_subscriptions(today=TODAY) == 1
    assert not _charges(far).exists()
    assert _charges(early).count() == 1


def test_first_charge_is_not_duplicated(clinic):
    due = TODAY + timedelta(days=2)
    subscription = _subscription(clinic, next_billing=due)
    FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        subscription=subscription,
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SUBSCRIPTION,
        amount=Decimal("600.00"),
        due_date=due,
    )
    assert bill_due_subscriptions(today=TODAY) == 0
    assert _charges(subscription).count() == 1
    subscription.refresh_from_db()
    assert subscription.next_billing_date > due


def test_paused_and_ended_subscriptions_are_not_billed(clinic):
    paused = _subscription(clinic, next_billing=TODAY + timedelta(days=1), status=MonthlySubscription.Status.PAUSED)
    ending = _subscription(clinic, next_billing=TODAY + timedelta(days=1), end_date=TODAY - timedelta(days=1))
    assert bill_due_subscriptions(today=TODAY) == 0
    assert not _charges(paused).exists() and not _charges(ending).exists()
    ending.refresh_from_db()
    assert ending.status == MonthlySubscription.Status.ENDED


def test_late_subscription_catches_up_a_few_months(clinic):
    subscription = _subscription(clinic, next_billing=date(2026, 8, 20))
    assert bill_due_subscriptions(today=TODAY) == 3  # agosto, setembro e outubro nesta rodada
    assert bill_due_subscriptions(today=TODAY) == 1  # novembro na seguinte
    assert [charge.due_date.month for charge in _charges(subscription)] == [8, 9, 10, 11]


def test_sends_payment_link_when_mercado_pago_is_connected(clinic):
    PaymentGatewayAccount.objects.create(
        organization=clinic["organization"],
        access_token="APP_USR-ficticio-0000",
        account_id="123456",
        is_active=True,
    )
    subscription = _subscription(clinic, next_billing=TODAY + timedelta(days=5))
    bill_due_subscriptions(today=TODAY)
    charge = _charges(subscription).get()
    token = PublicCommunicationActionToken.objects.get(purpose=PublicCommunicationActionToken.Purpose.PAYMENT)
    assert token.metadata["transaction_id"] == charge.pk
    assert token.patient_id == clinic["patient"].pk


# ── Paciente troca de terapeuta ──────────────────────────────────────────────


@pytest.fixture
def new_therapist(clinic):
    user = make_user("terapeuta.nova@example.test", "Bia Terapeuta")
    add_member(clinic["organization"], user, OrganizationMembership.Role.THERAPIST, default=True)
    return user


def _transfer(patient, therapist):
    patient.therapist = therapist
    patient.save()


def test_subscription_follows_the_patient_to_the_new_therapist(clinic, new_therapist):
    subscription = _subscription(clinic, next_billing=TODAY + timedelta(days=3))

    _transfer(clinic["patient"], new_therapist)

    subscription.refresh_from_db()
    assert subscription.therapist == new_therapist
    assert bill_due_subscriptions(today=TODAY) == 1
    assert _charges(subscription).get().therapist == new_therapist


def test_subscription_already_stuck_is_billed_again(clinic, new_therapist):
    """Trocas feitas antes da correção: a rotina diária acerta sozinha."""

    subscription = _subscription(clinic, next_billing=TODAY + timedelta(days=3))
    type(clinic["patient"]).objects.filter(pk=clinic["patient"].pk).update(therapist=new_therapist)

    assert bill_due_subscriptions(today=TODAY) == 1
    assert _charges(subscription).get().therapist == new_therapist


def test_charges_issued_before_the_change_stay_with_the_previous_therapist(clinic, new_therapist):
    subscription = _subscription(clinic, next_billing=TODAY + timedelta(days=3))
    bill_due_subscriptions(today=TODAY)

    _transfer(clinic["patient"], new_therapist)

    charge = _charges(subscription).get()
    assert charge.therapist == clinic["therapist"]
    owner = make_user("dona.mensal@example.test", "Dona Fictícia")
    add_member(clinic["organization"], owner, OrganizationMembership.Role.OWNER, default=True)
    update_financial_transaction(
        actor=owner,
        financial_transaction=charge,
        validated_data={"due_date": TODAY + timedelta(days=9)},
        organization=clinic["organization"],
    )


def test_finished_subscription_keeps_its_therapist(clinic, new_therapist):
    ended = _subscription(clinic, next_billing=TODAY, status=MonthlySubscription.Status.ENDED)

    _transfer(clinic["patient"], new_therapist)

    ended.refresh_from_db()
    assert ended.therapist == clinic["therapist"]


def test_new_therapist_manages_the_subscription_and_the_previous_one_does_not(clinic, new_therapist):
    subscription = _subscription(clinic, next_billing=TODAY + timedelta(days=3))
    previous = make_user("outra@example.test", "Carla Terapeuta")
    add_member(clinic["organization"], previous, OrganizationMembership.Role.THERAPIST, default=True)
    _transfer(clinic["patient"], previous)
    _transfer(clinic["patient"], new_therapist)

    def pause(actor):
        return change_monthly_subscription_status(
            actor=actor,
            monthly_subscription=subscription,
            target_status=MonthlySubscription.Status.PAUSED,
            organization=clinic["organization"],
        )

    with pytest.raises(FinancialOwnershipError):
        pause(previous)
    assert pause(new_therapist).status == MonthlySubscription.Status.PAUSED
