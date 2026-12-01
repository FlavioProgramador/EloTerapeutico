"""O cargo na clínica decide o que cada pessoa recebe do paciente. Dados fictícios."""

from __future__ import annotations

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.users.models import User

pytestmark = pytest.mark.django_db

Role = OrganizationMembership.Role
API = "/api/v1"


def make_user(slug):
    return User.objects.create_user(email=f"{slug}@example.test", full_name=f"Pessoa {slug}", password="Teste-ficticio-1")  # nosec B106


@pytest.fixture
def clinic():
    owner = make_user("dona.acesso")
    organization = Organization.objects.create(
        name="Clínica fictícia", slug="clinica-acesso", status=Organization.Status.ACTIVE, created_by=owner
    )
    patient = Patient.objects.create(
        organization=organization, therapist=owner, full_name="Paciente Fictício", notes="anotação reservada"
    )
    for text, confidential in (("registro comum", False), ("registro reservado", True)):
        Evolution.objects.create(
            organization=organization,
            patient=patient,
            content=text,
            is_confidential=confidential,
            session_date=timezone.localdate(),
            created_by=owner,
        )
    return {"owner": owner, "organization": organization, "patient": patient}


def client_as(clinic, role, user=None):
    user = user or make_user(f"{role}.acesso")
    OrganizationMembership.objects.create(
        organization=clinic["organization"],
        user=user,
        role=role,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    client = APIClient()
    client.force_authenticate(user)
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    return client


@pytest.mark.parametrize("role", list(Role))
def test_every_role_receives_what_the_screens_use(clinic, role):
    client = client_as(clinic, role, clinic["owner"] if role in {Role.OWNER, Role.THERAPIST} else None)
    pk = clinic["patient"].pk
    row = client.get(f"{API}/patients/").json()["results"][0]
    assert {"id", "full_name", "display_name", "status", "status_display"} <= set(row)
    for path in ("", "form/"):
        data = client.get(f"{API}/patients/{pk}/{path}").json()
        assert {"id", "full_name", "status", "email", "phone"} <= set(data)
    assert "display_name" in client.get(f"{API}/patients/{pk}/dashboard/").json()["patient"]


@pytest.mark.parametrize("role", [Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER])
def test_administrative_roles_receive_the_minimum(clinic, role):
    client, pk = client_as(clinic, role), clinic["patient"].pk
    data = client.get(f"{API}/patients/{pk}/dashboard/").json()
    assert data["can_access_records"] is False
    assert data["latest_evolution"] is None and data["recent_documents"] == []
    for path in ("", "form/", "dashboard/"):
        body = client.get(f"{API}/patients/{pk}/{path}").content.decode()
        assert "registro" not in body and "anotação reservada" not in body
    assert client.get(f"{API}/records/patients/{pk}/clinical-evolutions/").status_code in {403, 404}


def test_reserved_record_is_only_for_the_author(clinic):
    url = f"{API}/patients/{clinic['patient'].pk}/dashboard/"
    assert client_as(clinic, Role.ADMIN).get(url).json()["latest_evolution"]["summary"] == "registro comum"
    owner = client_as(clinic, Role.OWNER, clinic["owner"])
    assert owner.get(url).json()["latest_evolution"]["summary"] == "registro reservado"


def test_preferences_follow_the_patients_one_can_open(clinic):
    url = f"{API}/communications/preferences/patient/{clinic['patient'].pk}/"
    assert client_as(clinic, Role.OWNER, clinic["owner"]).get(url).status_code == 200
    colleague = client_as(clinic, Role.THERAPIST)
    assert colleague.get(url).status_code == 404
    assert colleague.patch(url, {"allow_email": False}, format="json").status_code == 404
    assert colleague.get(f"{API}/communications/preferences/").json() == []
