"""Portal do paciente (dados fictícios)."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.models import PatientPortalAccess, PublicCommunicationActionToken
from apps.communications.services.public_actions import issue_document_access_link, issue_form_access_link
from apps.communications.tests.test_system_notifications import make_organization, make_patient, make_user
from apps.documents.models import GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.forms.models import FormSubmission, TherapeuticForm
from apps.scheduling.models import Appointment

pytestmark = pytest.mark.django_db

BASE = "/api/v1/public/communications/portal/"


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.portal@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-portal")
    patient = make_patient(organization, therapist)
    return {"therapist": therapist, "organization": organization, "patient": patient}


def _login(patient) -> APIClient:
    _, raw = PatientPortalAccess.issue(patient=patient, kind=PatientPortalAccess.Kind.LINK, ttl=timedelta(minutes=20))
    response = APIClient().post(f"{BASE}exchange/", {"token": raw}, format="json")
    assert response.status_code == 200, response.content
    client = APIClient()
    client.credentials(HTTP_X_PORTAL_SESSION=response.json()["session"])
    return client


def _appointment(clinic, *, days=2, status=Appointment.Status.SCHEDULED, patient=None):
    start = timezone.now() + timedelta(days=days)
    return Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=patient or clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        status=status,
        session_value=Decimal("150.00"),
    )


def _charge(clinic, *, status=FinancialTransaction.PaymentStatus.PENDING, patient=None):
    return FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=patient or clinic["patient"],
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SESSION,
        amount=Decimal("150.00"),
        payment_status=status,
        due_date=timezone.localdate() + timedelta(days=3),
    )


def _document(clinic, number: str):
    return GeneratedDocument.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        professional=clinic["therapist"],
        patient=clinic["patient"],
        title=f"Declaração fictícia {number}",
        document_type="declaration",
        category="declaracao",
        document_number=number,
        template_name_snapshot="Modelo fictício",
        professional_name_snapshot="Ana Terapeuta",
        status=GeneratedDocument.Status.COMPLETED,
        pdf_file=f"documentos/{number}.pdf",
    )


def _form_submission(clinic):
    form = TherapeuticForm.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        created_by=clinic["therapist"],
        updated_by=clinic["therapist"],
        name="Questionário fictício",
    )
    return FormSubmission.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        form=form,
        patient=clinic["patient"],
        status=FormSubmission.Status.DRAFT,
    )


def test_request_link_answers_the_same_for_any_email(clinic):
    known = APIClient().post(f"{BASE}request-link/", {"email": clinic["patient"].email.upper()}, format="json")
    unknown = APIClient().post(f"{BASE}request-link/", {"email": "ninguem@example.test"}, format="json")
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json() == {"sent": True}
    links = PatientPortalAccess.objects.filter(kind=PatientPortalAccess.Kind.LINK)
    assert links.count() == 1 and links.get().patient_id == clinic["patient"].pk


def test_link_is_single_use_and_expires(clinic):
    access, raw = PatientPortalAccess.issue(
        patient=clinic["patient"], kind=PatientPortalAccess.Kind.LINK, ttl=timedelta(minutes=20)
    )
    assert APIClient().post(f"{BASE}exchange/", {"token": raw}, format="json").status_code == 200
    assert APIClient().post(f"{BASE}exchange/", {"token": raw}, format="json").status_code == 401

    _, old = PatientPortalAccess.issue(patient=clinic["patient"], kind=PatientPortalAccess.Kind.LINK, ttl=timedelta(minutes=20))
    PatientPortalAccess.objects.filter(token_hash=PatientPortalAccess.objects.latest("pk").token_hash).update(
        expires_at=timezone.now() - timedelta(minutes=1)
    )
    assert APIClient().post(f"{BASE}exchange/", {"token": old}, format="json").status_code == 401


def test_overview_shows_only_this_patient_and_shared_items(clinic):
    visible = _appointment(clinic)
    _appointment(clinic, days=-1)  # passada
    _appointment(clinic, status=Appointment.Status.CANCELLED)
    other_patient = make_patient(clinic["organization"], clinic["therapist"], cpf="111.444.777-35")
    _appointment(clinic, patient=other_patient, days=3)
    charge = _charge(clinic)
    _charge(clinic, status=FinancialTransaction.PaymentStatus.PAID)
    _charge(clinic, patient=other_patient)

    shared = _document(clinic, "DOC-1")
    issue_document_access_link(clinic["therapist"], clinic["patient"], shared)
    _document(clinic, "DOC-2")  # nunca enviado ao paciente
    form = _form_submission(clinic)
    issue_form_access_link(clinic["therapist"], clinic["patient"], form)
    _form_submission(clinic)  # rascunho interno, nunca enviado

    data = _login(clinic["patient"]).get(f"{BASE}me/").json()
    assert data["first_name"] == "Paciente"
    assert [item["id"] for item in data["appointments"]] == [visible.pk]
    assert [item["id"] for item in data["charges"]] == [charge.pk]
    assert data["charges"][0]["can_pay_online"] is False
    assert [item["id"] for item in data["documents"]] == [shared.pk]
    assert [item["id"] for item in data["forms"]] == [form.pk]


def test_actions_issue_links_only_for_own_items(clinic):
    appointment = _appointment(clinic)
    other_patient = make_patient(clinic["organization"], clinic["therapist"], cpf="111.444.777-35")
    foreign = _appointment(clinic, patient=other_patient, days=3)
    client = _login(clinic["patient"])

    response = client.post(f"{BASE}action/", {"kind": "appointment", "id": appointment.pk}, format="json")
    assert response.status_code == 200
    raw = response.json()["path"].rsplit("/", 1)[-1]
    token = PublicCommunicationActionToken.resolve(raw)
    assert token.purpose == PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT
    assert token.appointment_id == appointment.pk and token.patient_id == clinic["patient"].pk

    assert client.post(f"{BASE}action/", {"kind": "appointment", "id": foreign.pk}, format="json").status_code == 400
    # Sem conta Mercado Pago conectada, pagar não está disponível.
    charge = _charge(clinic)
    assert client.post(f"{BASE}action/", {"kind": "charge", "id": charge.pk}, format="json").status_code == 400


def test_session_is_required_and_logout_ends_it(clinic):
    assert APIClient().get(f"{BASE}me/").status_code == 401
    anonymous = APIClient()
    anonymous.credentials(HTTP_X_PORTAL_SESSION="inventado")
    assert anonymous.get(f"{BASE}me/").status_code == 401

    client = _login(clinic["patient"])
    assert client.get(f"{BASE}me/").status_code == 200
    assert client.post(f"{BASE}logout/").status_code == 204
    assert client.get(f"{BASE}me/").status_code == 401


def test_link_cannot_be_used_as_session(clinic):
    _, raw = PatientPortalAccess.issue(patient=clinic["patient"], kind=PatientPortalAccess.Kind.LINK, ttl=timedelta(minutes=20))
    client = APIClient()
    client.credentials(HTTP_X_PORTAL_SESSION=raw)
    assert client.get(f"{BASE}me/").status_code == 401
