import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.patients.models import Patient, PatientProfessional
from apps.records.models import Anamnesis, Evolution
from apps.users.models import User


@pytest.fixture
def owner(db):
    return User.objects.create_user(
        email="owner@example.com",
        password="password",
        full_name="Owner Therapist",
        role=User.Role.THERAPIST,
    )


@pytest.fixture
def shared_therapist(db):
    return User.objects.create_user(
        email="shared@example.com",
        password="password",
        full_name="Shared Therapist",
        role=User.Role.THERAPIST,
    )


@pytest.fixture
def other_therapist(db):
    return User.objects.create_user(
        email="other@example.com",
        password="password",
        full_name="Other Therapist",
        role=User.Role.THERAPIST,
    )


@pytest.fixture
def admin_user(db):
    return User.objects.create_user(
        email="admin@example.com",
        password="password",
        full_name="Admin User",
        role=User.Role.ADMIN,
    )


@pytest.fixture
def patient(owner):
    return Patient.objects.create(
        full_name="Test Patient",
        therapist=owner,
        status=Patient.Status.ACTIVE,
    )


@pytest.fixture
def link(patient, shared_therapist, owner):
    return PatientProfessional.objects.create(
        patient=patient, professional=shared_therapist, assigned_by=owner, is_active=True
    )


@pytest.mark.django_db
def test_anamnesis_view_shared_access_allowed(owner, shared_therapist, patient, link):
    """
    Regression: AnamnesisView._get_patient now allows shared therapists.
    """
    Anamnesis.objects.create(patient=patient, chief_complaint="Complaint", created_by=owner)

    client = APIClient()
    client.force_authenticate(shared_therapist)

    url = f"/api/v1/records/patients/{patient.id}/anamnesis/"
    response = client.get(url)

    assert response.status_code == 200


@pytest.mark.django_db
def test_evolution_viewset_shared_access_allowed(owner, shared_therapist, patient, link):
    """
    Regression: EvolutionViewSet.get_queryset now allows shared therapists.
    """
    Evolution.objects.create(patient=patient, content="Note", session_date=timezone.localdate(), created_by=owner)

    client = APIClient()
    client.force_authenticate(shared_therapist)

    url = f"/api/v1/records/evolutions/?patient={patient.id}"
    response = client.get(url)

    assert response.status_code == 200


@pytest.mark.django_db
def test_evolution_viewset_confidentiality_enforced(owner, other_therapist, patient):
    """
    Regression: EvolutionViewSet filters out confidential evolutions from other therapists.
    """
    ev = Evolution.objects.create(
        patient=patient,
        content="Secret note",
        session_date=timezone.localdate(),
        created_by=other_therapist,
        is_confidential=True,
    )

    client = APIClient()
    client.force_authenticate(owner)  # owner of the patient

    url = f"/api/v1/records/evolutions/?patient={patient.id}"
    response = client.get(url)

    assert response.status_code == 200
    results = response.data.get("results", response.data)
    assert not any(item["id"] == ev.id for item in results)


@pytest.mark.django_db
def test_evolution_viewset_admin_confidentiality_enforced(admin_user, owner, patient):
    """
    Regression: Admin cannot see confidential evolutions without explicit permission.
    """
    ev = Evolution.objects.create(
        patient=patient,
        content="Secret note",
        session_date=timezone.localdate(),
        created_by=owner,
        is_confidential=True,
    )

    client = APIClient()
    client.force_authenticate(admin_user)

    url = f"/api/v1/records/evolutions/{ev.id}/"
    response = client.get(url)

    assert response.status_code == 404  # Because it's filtered from queryset


@pytest.mark.django_db
def test_evolution_viewset_admin_edit_blocked(admin_user, owner, patient):
    """
    Regression: Admin cannot edit notes they didn't create.
    """
    ev = Evolution.objects.create(
        patient=patient,
        content="Original note",
        session_date=timezone.localdate(),
        created_by=owner,
    )

    client = APIClient()
    client.force_authenticate(admin_user)

    url = f"/api/v1/records/evolutions/{ev.id}/"
    response = client.patch(url, {"content": "Edited by admin"}, format="json")

    assert response.status_code == 403
    ev.refresh_from_db()
    assert ev.content == "Original note"


@pytest.mark.django_db
def test_anamnesis_put_cannot_reassign_patient(owner, patient):
    """
    Regression: Ensure that PUT/PATCH cannot reassign the patient of an existing anamnesis.
    """
    # Create another patient owned by owner
    other_patient = Patient.objects.create(
        full_name="Other Patient",
        therapist=owner,
        status=Patient.Status.ACTIVE,
    )

    anamnesis = Anamnesis.objects.create(
        patient=patient,
        chief_complaint="Complaint A",
        created_by=owner,
    )

    client = APIClient()
    client.force_authenticate(owner)

    url = f"/api/v1/records/patients/{patient.id}/anamnesis/"

    # Try PUT request reassigning patient_id to other_patient
    response = client.put(url, {
        "patient_id": other_patient.id,
        "chief_complaint": "Modified Complaint",
    }, format="json")

    assert response.status_code == 400
    assert "patient_id" in response.data["error"]["details"]

    anamnesis.refresh_from_db()
    assert anamnesis.patient == patient


@pytest.mark.django_db
def test_locked_evolution_update_is_rejected_and_not_saved(owner, patient):
    """
    Regression: perform_update devolvia Response, o DRF ignorava e respondia 200
    sem salvar. Agora a edição de evolução bloqueada responde 400.
    """
    ev = Evolution.objects.create(
        patient=patient,
        content="Texto original",
        session_date=timezone.localdate(),
        created_by=owner,
    )
    Evolution.objects.filter(pk=ev.pk).update(is_locked=True)

    client = APIClient()
    client.force_authenticate(owner)
    response = client.patch(f"/api/v1/records/evolutions/{ev.id}/", {"content": "Texto alterado"}, format="json")

    assert response.status_code == 400
    ev.refresh_from_db()
    assert ev.content == "Texto original"


@pytest.mark.django_db
@pytest.mark.parametrize(("author", "expected"), [("owner", 201), ("shared", 403), ("other", 404)])
def test_only_the_author_adds_an_addendum(owner, shared_therapist, other_therapist, patient, link, author, expected):
    """Aditivo retifica a evolução: segue a mesma regra de autoria da edição."""

    evolution = Evolution.objects.create(
        patient=patient, content="Nota fictícia", session_date=timezone.localdate(), created_by=owner
    )
    evolution.lock()
    client = APIClient()
    client.force_authenticate({"owner": owner, "shared": shared_therapist, "other": other_therapist}[author])

    response = client.post(
        f"/api/v1/records/evolutions/{evolution.pk}/addendum/",
        {"reason": "Correção fictícia do registro", "content": "Complemento fictício da evolução."},
        format="json",
    )

    assert response.status_code == expected, response.content
    assert evolution.addenda.count() == (1 if expected == 201 else 0)


@pytest.mark.django_db
def test_not_found_does_not_tell_whether_the_record_exists(owner, other_therapist, patient):
    """Meta de outro paciente e meta inexistente precisam dar a mesma resposta."""

    from apps.records.treatment_models import TreatmentGoal

    goal = TreatmentGoal.objects.create(patient=patient, title="Meta fictícia", created_by=owner)
    client = APIClient()
    client.force_authenticate(other_therapist)

    foreign = client.get(f"/api/v1/records/goals/{goal.pk}/")
    missing = client.get("/api/v1/records/goals/999999/")

    assert foreign.status_code == missing.status_code == 404
    assert foreign.json() == missing.json()
    assert "Patient" not in foreign.content.decode()
