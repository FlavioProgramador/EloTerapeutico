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


# --- Quem gere o cadastro: o cargo na clínica, não o papel da conta --------------------


@pytest.fixture
def colleague(clinic):
    """Outro terapeuta da clínica, com um paciente dele."""

    user = make_user("colega.acesso")
    client = client_as(clinic, Role.THERAPIST, user)
    patient = Patient.objects.create(organization=clinic["organization"], therapist=user, full_name="Paciente do Colega")
    return {"user": user, "client": client, "patient": patient}


def edit(client, patient, **data):
    return client.patch(f"{API}/patients/{patient.pk}/", data, format="json")


@pytest.mark.parametrize("role", [Role.OWNER, Role.ADMIN])
@pytest.mark.parametrize("sends_therapist", [True, False])
def test_management_edits_the_patient_of_a_colleague_without_taking_it(clinic, colleague, role, sends_therapist):
    client = client_as(clinic, role, clinic["owner"] if role == Role.OWNER else None)
    extra = {"therapist": colleague["user"].pk} if sends_therapist else {}
    response = edit(client, colleague["patient"], full_name="Nome Corrigido", **extra)
    assert response.status_code == 200, response.content
    colleague["patient"].refresh_from_db()
    assert colleague["patient"].full_name == "Nome Corrigido"
    assert colleague["patient"].therapist == colleague["user"]


def test_therapist_edits_only_the_own_patients(clinic, colleague):
    assert edit(colleague["client"], clinic["patient"], full_name="Invasão").status_code in {403, 404}
    assert edit(colleague["client"], colleague["patient"], full_name="Meu Paciente").status_code == 200
    response = edit(colleague["client"], colleague["patient"], therapist=clinic["owner"].pk)
    assert response.status_code == 400
    colleague["patient"].refresh_from_db()
    assert colleague["patient"].therapist == colleague["user"]


def test_management_moves_the_patient_only_inside_the_clinic(clinic, colleague):
    owner = client_as(clinic, Role.OWNER, clinic["owner"])
    assert edit(owner, clinic["patient"], therapist=colleague["user"].pk).status_code == 200
    clinic["patient"].refresh_from_db()
    assert clinic["patient"].therapist == colleague["user"]

    stranger = make_user("fora.acesso")
    desk = make_user("balcao.acesso")
    client_as(clinic, Role.RECEPTIONIST, desk)
    for target in (stranger, desk):  # de outra clínica e quem não atende
        assert edit(owner, clinic["patient"], therapist=target.pk).status_code == 400
    OrganizationMembership.objects.filter(user=colleague["user"]).update(status="revoked")
    assert edit(owner, colleague["patient"], full_name="Segue editável").status_code == 200


NEW = {"full_name": "Paciente Novo Fictício", "birth_date": "1990-01-01", "phone": "11900000000"}


@pytest.mark.parametrize("role", [Role.OWNER, Role.ADMIN, Role.RECEPTIONIST])
def test_new_patient_goes_to_the_chosen_professional_of_the_clinic(clinic, colleague, role):
    client = client_as(clinic, role, clinic["owner"] if role == Role.OWNER else None)
    response = client.post(f"{API}/patients/", {**NEW, "therapist": colleague["user"].pk}, format="json")
    assert response.status_code == 201, response.content
    assert Patient.objects.get(full_name=NEW["full_name"]).therapist == colleague["user"]
    stranger = make_user("fora.novo")
    response = client.post(f"{API}/patients/", {**NEW, "full_name": "Outro", "therapist": stranger.pk}, format="json")
    assert response.status_code == 400
    assert not Patient.objects.filter(full_name="Outro").exists()


def test_professional_list_follows_the_role(clinic, colleague):
    url = f"{API}/patients/professionals/"
    both = {clinic["owner"].pk, colleague["user"].pk}
    owner = client_as(clinic, Role.OWNER, clinic["owner"])
    desk = client_as(clinic, Role.RECEPTIONIST)
    for client in (owner, desk):
        assert {item["id"] for item in client.get(url).json()} == both
    assert {item["id"] for item in colleague["client"].get(url).json()} == {colleague["user"].pk}


@pytest.mark.parametrize("role", list(Role))
def test_reminder_is_changed_only_by_who_treats_the_patient(clinic, role):
    client = client_as(clinic, role, clinic["owner"] if role == Role.OWNER else None)
    response = client.patch(f"{API}/patients/{clinic['patient'].pk}/reminders/", {"enabled": False}, format="json")
    assert (response.status_code == 200) is (role in {Role.OWNER, Role.ADMIN})
    clinic["patient"].refresh_from_db()
    assert clinic["patient"].reminders_enabled is not (role in {Role.OWNER, Role.ADMIN})


@pytest.mark.parametrize("role", list(Role))
def test_screen_receives_the_scopes_of_the_role(clinic, role):
    client = client_as(clinic, role, clinic["owner"] if role == Role.OWNER else None)
    data = client.post(f"{API}/organizations/{clinic['organization'].pk}/activate/", {}, format="json").json()
    expected = "all" if role in {Role.OWNER, Role.ADMIN} else "own" if role == Role.THERAPIST else "none"
    assert data["membership"]["scopes"]["patients.manage"] == expected
