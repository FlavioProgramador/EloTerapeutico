"""Listagem de pacientes: resumo do acompanhamento e filtro de evolução pendente."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db

ROLE = OrganizationMembership.Role
URL = "/api/v1/patients/"


def _user(email: str) -> User:
    return User.objects.create_user(
        email=email,
        full_name=email.split("@")[0],
        password="TestPassword123!",
        role=User.Role.THERAPIST,
    )


def _appointment(organization, therapist, patient, *, days_ago, status):
    start = timezone.now() - timedelta(days=days_ago)
    return Appointment.objects.create(
        organization=organization,
        therapist=therapist,
        patient=patient,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        status=status,
        session_value=Decimal("150.00"),
    )


@pytest.fixture
def clinic():
    therapist = _user("terapeuta.lista@example.test")
    organization = Organization.objects.create(
        name="Clinica Lista",
        slug="clinica-lista",
        organization_type=Organization.Type.CLINIC,
        created_by=therapist,
    )
    OrganizationMembership.objects.create(
        organization=organization,
        user=therapist,
        role=ROLE.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    reception = _user("recepcao.lista@example.test")
    OrganizationMembership.objects.create(
        organization=organization,
        user=reception,
        role=ROLE.RECEPTIONIST,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    with_pending = Patient.objects.create(
        organization=organization, therapist=therapist, full_name="Paciente Ficticio Pendente"
    )
    up_to_date = Patient.objects.create(
        organization=organization, therapist=therapist, full_name="Paciente Ficticio Em Dia"
    )

    _appointment(organization, therapist, with_pending, days_ago=7, status=Appointment.Status.COMPLETED)
    _appointment(organization, therapist, with_pending, days_ago=14, status=Appointment.Status.MISSED)
    registered = _appointment(organization, therapist, up_to_date, days_ago=3, status=Appointment.Status.COMPLETED)
    Evolution.objects.create(
        patient=up_to_date,
        appointment=registered,
        created_by=therapist,
        session_date=timezone.localdate() - timedelta(days=3),
        content="Registro clinico ficticio.",
    )
    return {"organization": organization, "therapist": therapist, "reception": reception}


def _get(clinic, user, **params):
    client = APIClient()
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    client.force_authenticate(user)
    return client.get(URL, params)


def _rows(response):
    body = response.json()
    return {row["full_name"]: row for row in body.get("results", body)}


def test_list_brings_follow_up_counts(clinic):
    rows = _rows(_get(clinic, clinic["therapist"]))

    pending = rows["Paciente Ficticio Pendente"]
    assert pending["total_sessions"] == 1
    assert pending["missed_sessions"] == 1
    assert pending["pending_evolutions"] == 1
    assert pending["last_session"] is not None

    up_to_date = rows["Paciente Ficticio Em Dia"]
    assert up_to_date["pending_evolutions"] == 0
    assert up_to_date["latest_evolution_at"] is not None


def test_pending_evolution_filter(clinic):
    rows = _rows(_get(clinic, clinic["therapist"], pending_evolution="true"))

    assert set(rows) == {"Paciente Ficticio Pendente"}


def test_reception_does_not_see_or_filter_by_evolution(clinic):
    response = _get(clinic, clinic["reception"], pending_evolution="true")
    rows = _rows(response)

    assert response.status_code == 200
    # O filtro é ignorado: a recepção continua vendo todos os pacientes.
    assert set(rows) == {"Paciente Ficticio Pendente", "Paciente Ficticio Em Dia"}
    assert all("pending_evolutions" not in row for row in rows.values())
    assert all("latest_evolution_at" not in row for row in rows.values())
