"""Papéis administrativos não leem prontuário, mesmo dentro do próprio tenant.

A matriz de capabilities concede ``records.view`` somente a proprietário,
administrador e terapeuta. Financeiro, recepção e somente leitura enxergam o
cadastro do paciente, mas não anamnese, evoluções ou anexos clínicos.
"""

import pytest
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.patients.services.access_control import (
    can_access_clinical_record,
    can_access_patient,
)
from apps.records.models import Evolution
from apps.users.models import User

pytestmark = [pytest.mark.django_db, pytest.mark.security]

ROLE = OrganizationMembership.Role


def _user(email: str) -> User:
    return User.objects.create_user(
        email=email,
        full_name=email.split("@")[0],
        password="TestPassword123!",
        role=User.Role.THERAPIST,
    )


@pytest.fixture
def clinic():
    owner = _user("owner.gate@example.test")
    organization = Organization.objects.create(
        name="Clinica Gate",
        slug="clinica-gate",
        organization_type=Organization.Type.CLINIC,
        created_by=owner,
    )
    OrganizationMembership.objects.create(
        organization=organization,
        user=owner,
        role=ROLE.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    therapist = _user("terapeuta.gate@example.test")
    OrganizationMembership.objects.create(
        organization=organization,
        user=therapist,
        role=ROLE.THERAPIST,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    patient = Patient.objects.create(
        organization=organization,
        therapist=therapist,
        full_name="Paciente Ficticio Gate",
    )
    evolution = Evolution.objects.create(
        patient=patient,
        created_by=therapist,
        session_date=timezone.localdate(),
        content="Registro clinico ficticio.",
    )
    return organization, therapist, patient, evolution


def _member(organization, role) -> User:
    user = _user(f"{role}.gate@example.test")
    OrganizationMembership.objects.create(
        organization=organization,
        user=user,
        role=role,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    return user


def _client(user, organization=None) -> APIClient:
    client = APIClient()
    client.force_authenticate(user)
    if organization is not None:
        client.credentials(HTTP_X_ORGANIZATION_ID=str(organization.pk))
    return client


@pytest.mark.parametrize("role", [ROLE.FINANCE, ROLE.VIEWER, ROLE.RECEPTIONIST])
def test_administrative_roles_cannot_read_clinical_record(clinic, role):
    organization, _, patient, evolution = clinic
    user = _member(organization, role)
    client = _client(user, organization)

    assert can_access_clinical_record(user, patient) is False

    for url in (
        f"/api/v1/records/patients/{patient.pk}/workspace/",
        f"/api/v1/records/patients/{patient.pk}/anamnesis/",
        f"/api/v1/records/patients/{patient.pk}/clinical-evolutions/",
        f"/api/v1/records/evolutions/?patient={patient.pk}",
        f"/api/v1/records/evolutions/{evolution.pk}/",
    ):
        response = client.get(url)
        assert response.status_code in {
            status.HTTP_403_FORBIDDEN,
            status.HTTP_404_NOT_FOUND,
        }, (url, response.status_code)

    listing = client.get("/api/v1/records/evolutions/")
    assert listing.status_code == status.HTTP_200_OK
    results = listing.data.get("results", listing.data)
    assert all(item["id"] != evolution.pk for item in results)


@pytest.mark.parametrize("role", [ROLE.FINANCE, ROLE.VIEWER])
def test_administrative_roles_keep_patient_registry_access(clinic, role):
    organization, _, patient, _ = clinic
    user = _member(organization, role)

    assert can_access_patient(user, patient) is True
    response = _client(user, organization).get(f"/api/v1/patients/{patient.pk}/")
    assert response.status_code == status.HTTP_200_OK
    # Ficha administrativa: sem CPF, responsável ou observações.
    for sensitive in ("cpf", "guardian_cpf", "notes", "address", "birth_date"):
        assert sensitive not in response.data


def test_responsible_therapist_still_reads_clinical_record(clinic):
    organization, therapist, patient, evolution = clinic
    client = _client(therapist, organization)

    assert can_access_clinical_record(therapist, patient) is True
    assert client.get(f"/api/v1/records/patients/{patient.pk}/workspace/").status_code == 200
    response = client.get(f"/api/v1/records/evolutions/?patient={patient.pk}")
    assert response.status_code == status.HTTP_200_OK
    results = response.data.get("results", response.data)
    assert any(item["id"] == evolution.pk for item in results)


def test_global_admin_role_does_not_list_other_tenants_evolutions(clinic):
    _, _, _, evolution = clinic
    platform_admin = User.objects.create_user(
        email="plataforma.gate@example.test",
        full_name="Admin Plataforma",
        password="TestPassword123!",
        role=User.Role.ADMIN,
    )
    other = Organization.objects.create(
        name="Outra Clinica",
        slug="outra-clinica-gate",
        organization_type=Organization.Type.INDIVIDUAL,
        created_by=platform_admin,
    )
    OrganizationMembership.objects.create(
        organization=other,
        user=platform_admin,
        role=ROLE.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )

    response = _client(platform_admin).get("/api/v1/records/evolutions/")
    assert response.status_code == status.HTTP_200_OK
    results = response.data.get("results", response.data)
    assert all(item["id"] != evolution.pk for item in results)
