"""CPF é único dentro da organização, e a importação CSV grava na organização certa."""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.users.models import User

pytestmark = pytest.mark.django_db

CPF = "39053344705"  # CPF de teste válido, fictício
CSV = "full_name,cpf,birth_date\nPaciente Ficticio Importado,390.533.447-05,1990-01-01\n"


def _clinic(slug: str):
    therapist = User.objects.create_user(
        email=f"terapeuta.{slug}@example.test",
        full_name=f"Terapeuta {slug}",
        password="TestPassword123!",
        role=User.Role.THERAPIST,
    )
    organization = Organization.objects.create(
        name=f"Clinica {slug}",
        slug=f"clinica-{slug}",
        organization_type=Organization.Type.CLINIC,
        created_by=therapist,
    )
    OrganizationMembership.objects.create(
        organization=organization,
        user=therapist,
        role=OrganizationMembership.Role.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    client = APIClient()
    client.credentials(HTTP_X_ORGANIZATION_ID=str(organization.pk))
    client.force_authenticate(therapist)
    return organization, therapist, client


def _import(client, confirm: bool):
    upload = SimpleUploadedFile("pacientes.csv", CSV.encode("utf-8"), content_type="text/csv")
    return client.post(
        "/api/v1/patients/import-csv/",
        {"file": upload, "confirm": "true" if confirm else "false"},
        format="multipart",
    )


def test_same_cpf_can_be_imported_in_another_clinic():
    first_org, first_therapist, _ = _clinic("a")
    Patient.objects.create(organization=first_org, therapist=first_therapist, full_name="Paciente A", cpf=CPF)
    second_org, _, client = _clinic("b")

    preview = _import(client, confirm=False)
    assert preview.status_code == 200
    assert preview.data["duplicates"] == []

    confirmed = _import(client, confirm=True)
    assert confirmed.status_code == 201
    imported = Patient.objects.get(full_name="Paciente Ficticio Importado")
    # A organização vem da requisição, não de um valor padrão.
    assert imported.organization_id == second_org.pk


def test_cpf_repeated_in_the_same_clinic_is_flagged():
    organization, therapist, client = _clinic("c")
    Patient.objects.create(organization=organization, therapist=therapist, full_name="Paciente C", cpf=CPF)

    preview = _import(client, confirm=False)
    assert preview.data["duplicates"] == [{"line": 2, "cpf": "390.533.447-05"}]
    assert Patient.objects.filter(organization=organization).count() == 1
