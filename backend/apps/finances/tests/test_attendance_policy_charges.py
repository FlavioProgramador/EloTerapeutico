"""Políticas de falta e cancelamento das Configurações aplicadas às cobranças."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.scheduling.services.appointments import update_appointment_status
from apps.users.models import PracticeSettings, User

pytestmark = pytest.mark.django_db


@pytest.fixture
def clinic():
    therapist = User.objects.create_user(
        email="politica@example.test", password="SenhaForte123!", full_name="Terapeuta Fictícia"
    )
    organization = Organization.objects.create(name="Clínica Política", slug="clinica-politica", created_by=therapist)
    OrganizationMembership.objects.create(
        organization=organization,
        user=therapist,
        role=OrganizationMembership.Role.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
    )
    patient = Patient.objects.create(organization=organization, therapist=therapist, full_name="Paciente Fictício")
    return {"organization": organization, "therapist": therapist, "patient": patient}


def make_appointment(clinic, *, hours_from_now: float, value: str = "200.00") -> Appointment:
    start = timezone.now() + timedelta(hours=hours_from_now)
    return Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal(value),
    )


def set_status(clinic, appointment, status, **extra):
    return update_appointment_status(
        actor=clinic["therapist"],
        appointment=appointment,
        validated_data={"status": status, **extra},
    )


def charge_of(appointment):
    return FinancialTransaction.objects.filter(appointment=appointment).first()


def test_missed_session_is_charged_with_configured_percent(clinic):
    PracticeSettings.objects.create(user=clinic["therapist"], charge_no_show=True, no_show_fee_percent=50)
    appointment = make_appointment(clinic, hours_from_now=-2)

    set_status(clinic, appointment, Appointment.Status.MISSED)

    charge = charge_of(appointment)
    assert charge is not None
    assert charge.amount == Decimal("100.00")
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PENDING
    assert "Falta" in charge.description


def test_missed_session_without_policy_cancels_existing_charge(clinic):
    PracticeSettings.objects.create(user=clinic["therapist"], charge_no_show=False)
    appointment = make_appointment(clinic, hours_from_now=-2)
    set_status(clinic, appointment, Appointment.Status.CONFIRMED)
    assert charge_of(appointment).payment_status == FinancialTransaction.PaymentStatus.PENDING

    set_status(clinic, appointment, Appointment.Status.MISSED)

    assert charge_of(appointment).payment_status == FinancialTransaction.PaymentStatus.CANCELLED


def test_default_policy_keeps_full_charge_for_missed_session(clinic):
    appointment = make_appointment(clinic, hours_from_now=-2, value="150.00")

    set_status(clinic, appointment, Appointment.Status.MISSED)

    assert charge_of(appointment).amount == Decimal("150.00")


def test_late_cancellation_is_charged_when_enabled(clinic):
    PracticeSettings.objects.create(
        user=clinic["therapist"],
        cancellation_notice_hours=24,
        charge_late_cancellation=True,
        late_cancellation_fee_percent=100,
    )
    late = make_appointment(clinic, hours_from_now=3)
    early = make_appointment(clinic, hours_from_now=72)

    set_status(clinic, late, Appointment.Status.CANCELLED, cancellation_reason="Imprevisto")
    set_status(clinic, early, Appointment.Status.CANCELLED, cancellation_reason="Viagem")

    assert charge_of(late).amount == Decimal("200.00")
    assert charge_of(late).payment_status == FinancialTransaction.PaymentStatus.PENDING
    assert charge_of(early) is None


def test_cancellation_without_late_fee_cancels_charge(clinic):
    PracticeSettings.objects.create(user=clinic["therapist"], cancellation_notice_hours=24)
    appointment = make_appointment(clinic, hours_from_now=3)
    set_status(clinic, appointment, Appointment.Status.CONFIRMED)

    set_status(clinic, appointment, Appointment.Status.CANCELLED, cancellation_reason="Imprevisto")

    assert charge_of(appointment).payment_status == FinancialTransaction.PaymentStatus.CANCELLED


def test_zero_value_session_never_creates_charge(clinic):
    appointment = make_appointment(clinic, hours_from_now=-2, value="0.00")

    set_status(clinic, appointment, Appointment.Status.MISSED)

    assert charge_of(appointment) is None
