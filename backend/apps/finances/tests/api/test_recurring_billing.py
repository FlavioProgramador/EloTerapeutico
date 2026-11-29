"""Cobrança recorrente das mensalidades (dados fictícios)."""

from __future__ import annotations

from datetime import date, time, timedelta
from decimal import Decimal

import pytest

from apps.communications.models import PublicCommunicationActionToken
from apps.communications.tests.test_system_notifications import make_organization, make_patient, make_user
from apps.finances.models import FinancialTransaction, MonthlySubscription, PaymentGatewayAccount
from apps.finances.services.recurring_billing import bill_due_subscriptions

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
