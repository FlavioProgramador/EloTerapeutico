"""Quem pode gerar cobrança de quais sessões, por cargo na clínica (dados fictícios)."""

from __future__ import annotations

import pytest

from apps.finances.exceptions import IneligibleAppointmentChargeError
from apps.finances.models import FinancialTransaction
from apps.finances.services import generate_appointment_charges
from apps.finances.tests.api.test_transaction_roles import FULL_SCOPE, api, appointment, build_clinic
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db

URL = "/api/v1/finances/generate-monthly-charges/"


@pytest.fixture
def clinic():
    return build_clinic("cobrancas")


@pytest.fixture
def other_clinic():
    return build_clinic("cobrancas-vizinha")


def completed(clinic, *, therapist, patient):
    session = appointment(clinic, therapist=therapist, patient=patient)
    Appointment.objects.filter(pk=session.pk).update(status=Appointment.Status.COMPLETED)
    return session


@pytest.fixture
def own_session(clinic):
    return completed(clinic, therapist="therapist", patient="patient")


@pytest.fixture
def colleague_session(clinic):
    return completed(clinic, therapist="colleague", patient="colleague_patient")


def generate(clinic, who, *sessions):
    payload = {"appointment_ids": [item.pk for item in sessions], "due_date": "2026-07-15"}
    return api(clinic, who).post(URL, payload, format="json")


def test_therapist_charges_own_session(clinic, own_session):
    response = generate(clinic, "therapist", own_session)

    assert response.status_code == 201, response.data
    assert FinancialTransaction.objects.get().therapist == clinic["therapist"]


@pytest.mark.parametrize("account_role", [User.Role.THERAPIST, User.Role.SECRETARY])
def test_therapist_cannot_charge_a_colleagues_session(clinic, colleague_session, account_role):
    """Quem limita é o vínculo na clínica, não o papel da conta."""

    User.objects.filter(pk=clinic["therapist"].pk).update(role=account_role)
    clinic["therapist"].refresh_from_db()

    response = generate(clinic, "therapist", colleague_session)

    assert response.status_code == 400
    assert not FinancialTransaction.objects.exists()


def test_batch_with_a_colleagues_session_creates_nothing(clinic, own_session, colleague_session):
    response = generate(clinic, "therapist", own_session, colleague_session)

    assert response.status_code == 400
    assert not FinancialTransaction.objects.exists()


@pytest.mark.parametrize("who", FULL_SCOPE)
def test_full_scope_charges_the_whole_clinic(clinic, own_session, colleague_session, who):
    response = generate(clinic, who, own_session, colleague_session)

    assert response.status_code == 201, response.data
    assert set(FinancialTransaction.objects.values_list("appointment_id", "therapist_id")) == {
        (own_session.pk, clinic["therapist"].pk),
        (colleague_session.pk, clinic["colleague"].pk),
    }


@pytest.mark.parametrize("who", [*FULL_SCOPE, "therapist"])
def test_another_clinics_session_is_refused(clinic, other_clinic, who):
    foreign = completed(other_clinic, therapist="therapist", patient="patient")

    assert generate(clinic, who, foreign).status_code == 400
    assert not FinancialTransaction.objects.exists()


def test_service_limits_the_therapist_without_receiving_the_membership(clinic, colleague_session):
    with pytest.raises(IneligibleAppointmentChargeError):
        generate_appointment_charges(
            actor=clinic["therapist"],
            organization=clinic["org"],
            appointment_ids=[colleague_session.pk],
            due_date="2026-07-15",
        )

    assert not FinancialTransaction.objects.exists()


def test_service_refuses_who_has_no_active_membership(clinic, own_session):
    OrganizationMembership.objects.filter(organization=clinic["org"], user=clinic["admin"]).update(
        status=OrganizationMembership.Status.SUSPENDED
    )

    with pytest.raises(IneligibleAppointmentChargeError):
        generate_appointment_charges(
            actor=clinic["admin"],
            organization=clinic["org"],
            appointment_ids=[own_session.pk],
            due_date="2026-07-15",
        )

    assert not FinancialTransaction.objects.exists()
