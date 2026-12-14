"""Horários livres, bloqueios e pacotes: só profissionais da própria clínica (dados fictícios)."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment, PatientPackage, ScheduleBlock
from apps.users.models import User

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
SLOTS = "/api/v1/scheduling/appointments/check-availability/"
BLOCKS = "/api/v1/scheduling/schedule-blocks/"


def next_monday_at(hour: int):
    day = timezone.localtime() + timedelta(days=7)
    day += timedelta(days=(7 - day.weekday()) % 7)
    return day.replace(hour=hour, minute=0, second=0, microsecond=0)


@pytest.fixture
def clinics():
    owner = make_user("dona.escopo@example.test", "Dona Fictícia")
    clinic = make_organization(owner, "clinica-escopo")
    OrganizationMembership.objects.filter(organization=clinic, user=owner).update(role=Role.OWNER)
    colleague = make_user("colega.escopo@example.test", "Colega Fictícia")
    add_member(clinic, colleague, Role.THERAPIST, default=True)
    reception = make_user("recepcao.escopo@example.test", "Recepção Fictícia")
    User.objects.filter(pk=reception.pk).update(role=User.Role.SECRETARY)
    reception.refresh_from_db()
    add_member(clinic, reception, Role.RECEPTIONIST, default=True)
    outsider = make_user("fora.escopo@example.test", "Profissional de Outra Clínica")
    make_organization(outsider, "outra-clinica-escopo")
    return {"clinic": clinic, "owner": owner, "colleague": colleague, "reception": reception, "outsider": outsider}


def slots(clinics, who, therapist):
    return client_for(clinics[who], clinics["clinic"]).post(
        SLOTS,
        {"date": next_monday_at(9).date().isoformat(), "duration": 50, "therapist_id": therapist.pk},
        format="json",
    )


def block_payload(therapist):
    start = next_monday_at(9)
    return {
        "therapist": therapist.pk,
        "start_time": start.isoformat(),
        "end_time": (start + timedelta(hours=1)).isoformat(),
        "reason": ScheduleBlock.Reason.MEETING,
    }


@pytest.mark.parametrize("who", ["reception", "owner"])
def test_slots_of_another_clinic_are_not_found(clinics, who):
    assert slots(clinics, who, clinics["outsider"]).status_code == 404


@pytest.mark.parametrize("who", ["reception", "owner"])
def test_slots_follow_the_chosen_professional(clinics, who):
    start = next_monday_at(8)
    Appointment.objects.create(
        organization=clinics["clinic"],
        therapist=clinics["colleague"],
        patient=make_patient(clinics["clinic"], clinics["colleague"]),
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
    )
    response = slots(clinics, who, clinics["colleague"])
    assert response.status_code == 200
    assert "08:00" not in [item["start"] for item in response.json()]


def test_therapist_only_sees_own_slots(clinics):
    start = next_monday_at(8)
    Appointment.objects.create(
        organization=clinics["clinic"],
        therapist=clinics["owner"],
        patient=make_patient(clinics["clinic"], clinics["owner"]),
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
    )
    response = slots(clinics, "colleague", clinics["owner"])
    assert "08:00" in [item["start"] for item in response.json()]


@pytest.mark.parametrize("who", ["reception", "owner"])
def test_block_cannot_target_a_professional_of_another_clinic(clinics, who):
    response = client_for(clinics[who], clinics["clinic"]).post(
        BLOCKS, block_payload(clinics["outsider"]), format="json"
    )
    assert response.status_code == 400
    assert not ScheduleBlock.objects.exists()


@pytest.mark.parametrize("who", ["reception", "owner"])
def test_block_is_created_for_the_chosen_professional(clinics, who):
    response = client_for(clinics[who], clinics["clinic"]).post(
        BLOCKS, block_payload(clinics["colleague"]), format="json"
    )
    assert response.status_code == 201, response.content
    assert ScheduleBlock.objects.get().therapist == clinics["colleague"]


def test_therapist_block_is_always_their_own(clinics):
    response = client_for(clinics["colleague"], clinics["clinic"]).post(
        BLOCKS, block_payload(clinics["owner"]), format="json"
    )
    assert response.status_code == 201, response.content
    assert ScheduleBlock.objects.get().therapist == clinics["colleague"]


@pytest.mark.parametrize("body", [[], [1], None, "texto"])
def test_package_session_with_malformed_body_is_a_client_error(clinics, body):
    package = PatientPackage.objects.create(
        organization=clinics["clinic"],
        patient=make_patient(clinics["clinic"], clinics["colleague"]),
        therapist=clinics["colleague"],
        name="Pacote Fictício",
        sessions_contracted=4,
        total_value=Decimal("600.00"),
    )
    client = client_for(clinics["colleague"], clinics["clinic"])
    client.raise_request_exception = False
    response = client.post(f"/api/v1/scheduling/patient-packages/{package.pk}/add-session/", body, format="json")
    assert response.status_code == 400
