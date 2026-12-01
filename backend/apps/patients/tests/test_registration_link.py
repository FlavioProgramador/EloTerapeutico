"""Link de cadastro: token seguro, uso único, isolamento por clínica e revisão."""

import json
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.models import InAppNotification
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient, PatientRegistrationInvite, PatientRegistrationSubmission
from apps.patients.services.registration import CONSENT_VERSION, hash_token
from apps.users.models import User

pytestmark = pytest.mark.django_db

CONTEXT_URL = "/api/v1/patients/registration/public/context/"
SUBMIT_URL = "/api/v1/patients/registration/public/submit/"
PATIENT_CPF = "39053344705"  # CPF fictício válido
GUARDIAN_CPF = "11144477735"  # CPF fictício válido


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
    patient = Patient.objects.create(
        organization=organization,
        therapist=therapist,
        full_name=f"Paciente Ficticio {slug.upper()}",
        cpf=None,
        phone="11912345678",
        email=f"paciente.{slug}@example.test",
        notes="Observação administrativa que nunca deve vazar",
    )
    client = APIClient()
    client.credentials(HTTP_X_ORGANIZATION_ID=str(organization.pk))
    client.force_authenticate(therapist)
    return organization, therapist, patient, client


def _issue(client, patient):
    response = client.post(f"/api/v1/patients/{patient.pk}/registration-link/")
    assert response.status_code == 201, response.data
    token = response.data["path"].split("#token=", 1)[1]
    return response, token


def _payload(token, **overrides):
    data = {
        "token": token,
        "full_name": "Paciente Ficticio Completo",
        "birth_date": "1990-05-10",
        "cpf": "390.533.447-05",
        "gender": "F",
        "email": "novo.email@example.test",
        "phone": "(11) 98888-7777",
        "address": {
            "zip_code": "01310-100",
            "street": "Avenida Ficticia",
            "number": "100",
            "neighborhood": "Centro",
            "city": "São Paulo",
            "state": "sp",
        },
        "emergency_contact_name": "Contato Ficticio",
        "emergency_contact_relationship": "Irmã",
        "emergency_contact_phone": "11977776666",
        "consent_accepted": True,
        "consent_version": CONSENT_VERSION,
    }
    data.update(overrides)
    return data


def _public():
    return APIClient()


def test_link_token_is_random_hashed_and_expires_in_seven_days():
    _, _, patient, client = _clinic("a")
    response, token = _issue(client, patient)

    invite = PatientRegistrationInvite.objects.get(patient=patient)
    assert len(token) >= 40
    assert invite.token_hash == hash_token(token)
    assert token not in invite.token_hash
    assert invite.organization_id == patient.organization_id
    assert timedelta(days=6, hours=23) < invite.expires_at - timezone.now() <= timedelta(days=7)
    assert response.data["path"].startswith("/cadastro-paciente#token=")
    assert response["Cache-Control"].startswith("no-store")


def test_public_context_reveals_only_clinic_and_first_name():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)

    response = _public().post(CONTEXT_URL, {"token": token}, format="json")

    assert response.status_code == 200
    assert set(response.data) == {
        "clinic_name",
        "patient_first_name",
        "expires_at",
        "consent_version",
        "consent_text",
    }
    assert response.data["patient_first_name"] == "Paciente"
    assert response.data["clinic_name"] == "Clinica a"
    body = json.dumps(response.data, default=str)
    for secret in ("Ficticio A", "11912345678", "paciente.a@example.test", "Observação"):
        assert secret not in body


def test_valid_token_creates_pending_submission_without_touching_patient(django_capture_on_commit_callbacks):
    _, therapist, patient, client = _clinic("a")
    _, token = _issue(client, patient)

    with django_capture_on_commit_callbacks(execute=True):
        response = _public().post(SUBMIT_URL, _payload(token), format="json")

    assert response.status_code == 201, response.data
    patient.refresh_from_db()
    assert patient.full_name == "Paciente Ficticio A"  # nada aplicado antes da revisão
    submission = PatientRegistrationSubmission.objects.get(patient=patient)
    assert submission.status == "pending"
    assert submission.consent_version == CONSENT_VERSION
    assert submission.consent_accepted_at is not None
    assert PatientRegistrationInvite.objects.get(patient=patient).used_at is not None
    assert PATIENT_CPF in submission.payload  # descriptografado pelo ORM
    assert all(PATIENT_CPF not in value for value in _raw_payload(submission.pk))  # cifrado no banco
    assert InAppNotification.objects.filter(
        recipient=therapist, notification_type="patients.registration_submitted"
    ).exists()

    status_response = client.get(f"/api/v1/patients/{patient.pk}/registration-link/")
    assert status_response.data["status"] == "submitted"


def _raw_payload(pk):
    from django.db import connection

    with connection.cursor() as cursor:
        cursor.execute("SELECT payload FROM patients_patientregistrationsubmission WHERE id = %s", [pk])
        return [value for (value,) in cursor.fetchall()]


def test_reused_token_is_rejected():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)
    assert _public().post(SUBMIT_URL, _payload(token), format="json").status_code == 201

    again = _public().post(SUBMIT_URL, _payload(token), format="json")
    context = _public().post(CONTEXT_URL, {"token": token}, format="json")

    assert again.status_code == 410
    assert again.data["code"] == "link_used"
    assert context.status_code == 410
    assert PatientRegistrationSubmission.objects.filter(patient=patient).count() == 1


def test_expired_token_is_rejected_and_shows_expired_status():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)
    PatientRegistrationInvite.objects.filter(patient=patient).update(expires_at=timezone.now() - timedelta(minutes=1))

    response = _public().post(SUBMIT_URL, _payload(token), format="json")

    assert response.status_code == 410
    assert response.data["code"] == "link_expired"
    assert set(response.data) == {"code", "detail"}
    assert client.get(f"/api/v1/patients/{patient.pk}/registration-link/").data["status"] == "expired"


def test_new_link_invalidates_previous_one():
    _, _, patient, client = _clinic("a")
    _, first = _issue(client, patient)
    _, second = _issue(client, patient)

    assert _public().post(CONTEXT_URL, {"token": first}, format="json").status_code == 410
    assert _public().post(CONTEXT_URL, {"token": second}, format="json").status_code == 200


def test_unknown_token_gets_generic_error():
    response = _public().post(CONTEXT_URL, {"token": "x" * 43}, format="json")
    assert response.status_code == 410
    assert response.data["code"] == "link_invalid"


def test_other_clinic_cannot_manage_or_see_link_and_token_stays_bound_to_patient():
    _, _, patient_a, client_a = _clinic("a")
    _, _, patient_b, client_b = _clinic("b")
    _, token_a = _issue(client_a, patient_a)

    assert client_b.post(f"/api/v1/patients/{patient_a.pk}/registration-link/").status_code == 404
    assert client_b.get(f"/api/v1/patients/{patient_a.pk}/registration-link/").status_code == 404
    assert client_b.get(f"/api/v1/patients/{patient_a.pk}/registration-submission/").status_code == 404
    # Token da clínica A não serve para enviar e-mail pelo paciente da clínica B.
    email = client_b.post(
        f"/api/v1/patients/{patient_b.pk}/registration-link-email/", {"token": token_a}, format="json"
    )
    assert email.status_code == 409

    assert _public().post(SUBMIT_URL, _payload(token_a), format="json").status_code == 201
    assert PatientRegistrationSubmission.objects.get().patient_id == patient_a.pk
    assert not PatientRegistrationSubmission.objects.filter(patient=patient_b).exists()


def test_invite_with_mismatched_organization_is_rejected():
    org_a, _, patient_a, client_a = _clinic("a")
    org_b, _, _, _ = _clinic("b")
    _, token = _issue(client_a, patient_a)
    PatientRegistrationInvite.objects.filter(patient=patient_a).update(organization=org_b)

    assert _public().post(CONTEXT_URL, {"token": token}, format="json").status_code == 410
    assert org_a != org_b


def test_validation_rejects_bad_cpf_phone_cep_and_future_birth_date():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)
    future = (timezone.localdate() + timedelta(days=2)).isoformat()

    response = _public().post(
        SUBMIT_URL,
        _payload(
            token,
            cpf="111.111.111-11",
            phone="1234",
            birth_date=future,
            email="nao-e-email",
            address={**_payload(token)["address"], "zip_code": "123", "state": "XX"},
        ),
        format="json",
    )

    assert response.status_code == 400
    for field in ("cpf", "phone", "birth_date", "email", "address"):
        assert field in response.data
    assert PatientRegistrationInvite.objects.get(patient=patient).used_at is None


def test_consent_is_required():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)

    response = _public().post(SUBMIT_URL, _payload(token, consent_accepted=False), format="json")

    assert response.status_code == 400
    assert "consent_accepted" in response.data


def test_minor_requires_guardian():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)
    birth = timezone.localdate().replace(year=timezone.localdate().year - 10).isoformat()

    missing = _public().post(SUBMIT_URL, _payload(token, birth_date=birth, cpf=""), format="json")
    assert missing.status_code == 400
    assert {"guardian_name", "guardian_cpf", "guardian_phone"} <= set(missing.data)

    ok = _public().post(
        SUBMIT_URL,
        _payload(
            token,
            birth_date=birth,
            cpf="",
            guardian_name="Responsável Ficticio",
            guardian_relationship="Mãe",
            guardian_cpf=GUARDIAN_CPF,
            guardian_phone="11966665555",
        ),
        format="json",
    )
    assert ok.status_code == 201, ok.data


def test_therapist_reviews_and_applies_submission():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)
    _public().post(SUBMIT_URL, _payload(token), format="json")

    review = client.get(f"/api/v1/patients/{patient.pk}/registration-submission/")
    assert review.status_code == 200
    keys = {field["key"] for field in review.data["fields"]}
    assert {"full_name", "cpf", "address.zip_code"} <= keys

    applied = client.post(
        f"/api/v1/patients/{patient.pk}/registration-submission-review/",
        {"decision": "apply", "submission_id": review.data["id"]},
        format="json",
    )
    assert applied.status_code == 200, applied.data
    assert applied.data["status"] == "applied"
    patient.refresh_from_db()
    assert patient.full_name == "Paciente Ficticio Completo"
    assert patient.cpf == PATIENT_CPF
    assert patient.address["zip_code"] == "01310100"
    assert patient.address["state"] == "SP"
    assert patient.consent_terms_accepted is True
    assert patient.consent_at is not None


def test_apply_reports_cpf_conflict_without_changing_patient():
    organization, therapist, patient, client = _clinic("a")
    Patient.objects.create(organization=organization, therapist=therapist, full_name="Outro", cpf=PATIENT_CPF)
    _, token = _issue(client, patient)
    _public().post(SUBMIT_URL, _payload(token), format="json")
    submission = PatientRegistrationSubmission.objects.get(patient=patient)

    response = client.post(
        f"/api/v1/patients/{patient.pk}/registration-submission-review/",
        {"decision": "apply", "submission_id": submission.pk},
        format="json",
    )

    assert response.status_code == 409
    patient.refresh_from_db()
    assert patient.cpf is None
    submission.refresh_from_db()
    assert submission.status == "pending"


def test_discard_erases_submitted_data():
    _, _, patient, client = _clinic("a")
    _, token = _issue(client, patient)
    _public().post(SUBMIT_URL, _payload(token), format="json")
    submission = PatientRegistrationSubmission.objects.get(patient=patient)

    response = client.post(
        f"/api/v1/patients/{patient.pk}/registration-submission-review/",
        {"decision": "discard", "submission_id": submission.pk},
        format="json",
    )

    assert response.status_code == 200
    assert response.data["status"] == "discarded"
    submission.refresh_from_db()
    assert json.loads(submission.payload) == {}
