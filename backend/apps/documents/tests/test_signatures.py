"""Assinatura eletrônica: pedido, código, assinatura, recusa e comprovante (dados fictícios)."""

from __future__ import annotations

import re
from datetime import date, timedelta
from io import BytesIO

import pytest
from django.core import mail
from django.utils import timezone
from pypdf import PdfReader
from rest_framework.test import APIClient

from apps.audit.models import AuditLog
from apps.communications.models import Communication, InAppNotification, PatientPortalAccess
from apps.communications.services.patient_portal import action_link, overview
from apps.communications.services.scheduled_operations import schedule_operational_automations
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.documents.models import DocumentSignatureRequest, DocumentTemplate, GeneratedDocument
from apps.documents.services import signatures
from apps.documents.services.signature_ink import on_the_line
from apps.organizations.models import OrganizationMembership

from .test_signature_ink import DRAWING

pytestmark = pytest.mark.django_db

URL = "/api/v1/documents/generated/"
PUBLIC = "/api/v1/public/communications/actions/"
CPF = "529.982.247-25"
OTHER_CPF = "111.444.777-35"
Status = DocumentSignatureRequest.Status


@pytest.fixture
def clinic(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    therapist = make_user("assina@example.test", "Ana Terapeuta")
    therapist.email_verified_at = timezone.now()
    therapist.save()
    organization = make_organization(therapist, "clinica-assinatura")
    patient = make_patient(organization, therapist)
    patient.email = "paciente.assina@example.test"
    patient.save()
    template = DocumentTemplate.objects.create(
        organization=organization,
        owner=therapist,
        name="Contrato fictício",
        category="Contrato",
        document_type=DocumentTemplate.DocumentType.CONSENT,
        content="# Contrato\n\nEu, {{paciente.nome_completo}}, concordo.",
        created_by=therapist,
        updated_by=therapist,
    )
    client = client_for(therapist, organization)
    created = client.post(
        URL, {"template_public_id": str(template.public_id), "patient_id": patient.pk}, format="json"
    )
    assert created.status_code == 201, created.data
    public_id = created.data["public_id"]
    assert client.post(f"{URL}{public_id}/generate/").status_code == 200
    return {
        "therapist": therapist,
        "organization": organization,
        "patient": patient,
        "client": client,
        "document": GeneratedDocument.objects.get(public_id=public_id),
        "url": f"{URL}{public_id}/",
    }


def ask(clinic, **data):
    return clinic["client"].post(f"{clinic['url']}request-signature/", data, format="json")


def link(clinic, **data) -> str:
    response = ask(clinic, **data)
    assert response.status_code == 200, response.data
    return f"{PUBLIC}{response.data['url'].rsplit('/', 1)[1]}/"


def last_code() -> str:
    return re.search(r"\b\d{6}\b", mail.outbox[-1].body).group()


def sign(url, *, code=None, **changes):
    data = {"name": "Paciente Fictícia da Silva", "cpf": CPF, "accepted": True, "code": code or last_code(), **changes}
    return APIClient().post(f"{url}sign/", data, format="json")


def open_and_get_code(url):
    assert APIClient().get(f"{url}signature-document/").status_code == 200
    assert APIClient().post(f"{url}signature-code/").status_code == 200


def pdf_text(content: bytes) -> str:
    return "\n".join(page.extract_text() for page in PdfReader(BytesIO(content)).pages)


def listed(clinic) -> dict:
    return clinic["client"].get(URL).data["results"][0]


# ── Antes de assinar ─────────────────────────────────────────────────────────


def test_generating_the_pdf_is_not_signing(clinic):
    assert clinic["document"].signed_at is None
    assert listed(clinic)["signature"] is None


def test_request_shows_as_waiting_and_can_go_by_email(clinic):
    response = ask(clinic, send_email=True)

    assert response.data["email_sent"] is True
    message = Communication.objects.get()
    assert response.data["url"].rsplit("/", 1)[0] in message.body
    assert message.recipients.get().destination == "paciente.assina@example.test"
    signature = listed(clinic)["signature"]
    assert signature["status"] == "pending"
    assert signature["signer_role"] == "patient"


def test_asking_again_keeps_a_single_request(clinic):
    ask(clinic)
    ask(clinic)
    assert DocumentSignatureRequest.objects.count() == 1


def test_signer_needs_an_email(clinic):
    clinic["patient"].email = ""
    clinic["patient"].save()

    response = ask(clinic)

    assert response.status_code == 409
    assert "e-mail" in response.data["detail"]


def test_minor_is_signed_by_the_guardian(clinic):
    patient = clinic["patient"]
    patient.birth_date = date.today() - timedelta(days=365 * 10)
    patient.guardian_name = "Responsável Fictício"
    patient.guardian_email = "responsavel@example.test"
    patient.guardian_cpf = OTHER_CPF
    patient.save()

    assert ask(clinic, signer="patient").status_code == 409
    url = link(clinic, send_email=True)

    assert Communication.objects.get().recipients.get().destination == "responsavel@example.test"
    page = APIClient().get(url).data["signature"]
    assert (page["signer_role"], page["signer_name"]) == ("guardian", "Responsável Fictício")
    open_and_get_code(url)
    assert mail.outbox[-1].to == ["responsavel@example.test"]
    assert sign(url).status_code == 400  # CPF do paciente, não do responsável
    assert sign(url, cpf=OTHER_CPF).status_code == 200


def test_draft_cannot_be_signed(clinic):
    GeneratedDocument.objects.filter(pk=clinic["document"].pk).update(status="draft")
    assert ask(clinic).status_code == 409


def test_sending_again_right_away_queues_a_new_message(clinic):
    """Se o primeiro e-mail falhou, reenviar no mesmo minuto precisa sair de verdade."""

    first = ask(clinic, send_email=True).data["url"]
    second = ask(clinic, send_email=True).data["url"]

    bodies = [item.body for item in Communication.objects.order_by("pk")]
    assert len(bodies) == 2
    assert first in bodies[0] and second in bodies[1]


# ── Assinar ──────────────────────────────────────────────────────────────────


def test_full_signature_keeps_the_original_and_adds_the_receipt(clinic, django_capture_on_commit_callbacks):
    document = clinic["document"]
    original = document.pdf_file.open("rb").read()
    url = link(clinic)
    page = APIClient().get(url)
    assert page.data["purpose"] == "document_signature"
    assert page.data["signature"]["state"] == "pending"
    assert "paciente.assina@example.test" not in str(page.data)
    open_and_get_code(url)

    with django_capture_on_commit_callbacks(execute=True):
        response = sign(url)

    assert response.status_code == 200, response.data
    assert response.data["signature"]["state"] == "signed"
    document.refresh_from_db()
    request = document.signature_requests.get()
    assert request.status == Status.SIGNED
    assert document.signed_at == request.signed_at
    assert document.pdf_file.open("rb").read() == original
    assert request.document_hash == GeneratedDocument.calculate_hash(original)

    signed = b"".join(clinic["client"].get(f"{clinic['url']}download/").streaming_content)
    assert signed == b"".join(APIClient().get(f"{url}signature-document/").streaming_content)
    assert request.signed_pdf_hash == GeneratedDocument.calculate_hash(signed)
    text = pdf_text(signed)
    assert "Paciente Fictícia da Silva" in text
    assert "***.982.247-**" in text
    assert CPF not in text
    assert request.document_hash[:16] in text.replace("\n", "")
    assert len(PdfReader(BytesIO(signed)).pages) == len(PdfReader(BytesIO(original)).pages) + 1
    assert listed(clinic)["signature"]["status"] == "signed"
    assert InAppNotification.objects.filter(recipient=clinic["therapist"], title="Documento assinado").exists()
    assert AuditLog.objects.filter(source="documents.signature", object_id=str(document.pk)).exists()


def test_drawn_signature_shows_on_the_last_page(clinic):
    url = link(clinic)
    open_and_get_code(url)

    assert sign(url, drawing=DRAWING).status_code == 200

    request = DocumentSignatureRequest.objects.get()
    assert request.signature_method == "drawn"
    assert request.signature_image == signatures.ink_from_strokes(DRAWING)
    page = signatures.receipt_html(request)
    assert on_the_line(request.signature_image) in page and on_the_line("") not in page
    text = pdf_text(clinic["document"].signature_requests.get().signed_pdf.read())
    assert "Desenhada na tela" in text and "Paciente · CPF ***.982.247-**" in text and "Não usa certificado" in text


def test_typed_name_becomes_the_signature(clinic):
    url = link(clinic)
    open_and_get_code(url)
    sign(url)

    request = DocumentSignatureRequest.objects.get()
    assert request.signature_method == "typed"
    assert request.signature_image == signatures.ink_from_name("Paciente Fictícia da Silva")
    assert "Nome digitado, em letra cursiva" in signatures.receipt_html(request)


def test_receipt_with_a_long_name_fits_one_page(clinic):
    url = link(clinic)
    open_and_get_code(url)
    name = "Maria Antonieta Fictícia de Albuquerque Cavalcanti Montenegro e Vasconcelos"
    assert sign(url, name=name).status_code == 200

    request = DocumentSignatureRequest.objects.get()
    pages = PdfReader(BytesIO(request.signed_pdf.read())).pages
    assert len(pages) == len(PdfReader(BytesIO(clinic["document"].pdf_file.open("rb").read())).pages) + 1
    assert name in " ".join(pages[-1].extract_text().split())


def test_bad_drawing_does_not_sign_nor_spend_the_code(clinic):
    url = link(clinic)
    open_and_get_code(url)

    response = sign(url, drawing={**DRAWING, "strokes": []})

    assert (response.status_code, response.data["field"]) == (400, "signature")
    request = DocumentSignatureRequest.objects.get()
    assert (request.status, request.code_attempts, request.signature_image) == (Status.PENDING, 0, "")
    assert sign(url, drawing=DRAWING).status_code == 200


def test_pending_document_has_no_patient_signature(clinic):
    url = link(clinic)
    text = pdf_text(b"".join(APIClient().get(f"{url}signature-document/").streaming_content))
    assert "Assinado em" not in text and "Comprovante" not in text


def test_personal_data_is_encrypted_at_rest(clinic, django_db_blocker):
    from django.db import connection

    url = link(clinic)
    open_and_get_code(url)
    sign(url, drawing=DRAWING)
    with connection.cursor() as cursor:
        cursor.execute("SELECT * FROM documents_documentsignaturerequest")
        row = str(cursor.fetchone())
    for value in ("Paciente Fictícia", "52998224725", CPF, "paciente.assina@example.test", "iVBOR"):
        assert value not in row


def test_code_never_reaches_the_team(clinic):
    """A equipe lê o histórico de Comunicações: com o código, poderia assinar pela pessoa."""

    url = link(clinic, send_email=True)
    open_and_get_code(url)
    code = last_code()

    assert mail.outbox[-1].to == ["paciente.assina@example.test"]
    assert not any(code in item.body for item in Communication.objects.all())
    request = DocumentSignatureRequest.objects.get()
    assert code not in request.code_hash
    assert code not in str(clinic["client"].get(clinic["url"]).data)


@pytest.mark.parametrize(
    ("changes", "field"),
    [
        ({"accepted": False}, "accepted"),
        ({"name": "Paciente"}, "name"),
        ({"cpf": "123.456.789-00"}, "cpf"),
        ({"cpf": OTHER_CPF}, "cpf"),
        ({"code": "abc"}, "code"),
    ],
)
def test_invalid_data_points_to_the_field(clinic, changes, field):
    url = link(clinic)
    open_and_get_code(url)

    response = sign(url, **changes)

    assert (response.status_code, response.data["field"]) == (400, field)
    assert DocumentSignatureRequest.objects.get().status == Status.PENDING


def test_document_must_be_opened_before_signing(clinic):
    url = link(clinic)
    APIClient().post(f"{url}signature-code/")
    assert sign(url).status_code == 400


def test_wrong_codes_run_out(clinic):
    url = link(clinic)
    open_and_get_code(url)
    right = last_code()
    wrong = "000000" if right != "000000" else "111111"
    for _ in range(signatures.MAX_ATTEMPTS):
        assert sign(url, code=wrong).status_code == 400

    assert sign(url, code=right).status_code == 400


def test_code_expires_and_has_a_pause_between_sends(clinic):
    url = link(clinic)
    open_and_get_code(url)
    assert APIClient().post(f"{url}signature-code/").status_code == 400

    DocumentSignatureRequest.objects.update(code_expires_at=timezone.now() - timedelta(seconds=1))
    assert sign(url).status_code == 400


def test_code_replaced_while_the_receipt_is_made_does_not_sign(clinic, monkeypatch):
    url = link(clinic)
    open_and_get_code(url)
    old = last_code()
    render = signatures.render_html_to_pdf

    def ask_another_code_meanwhile(*args, **kwargs):
        DocumentSignatureRequest.objects.update(code_sent_at=None)
        signatures.send_code(DocumentSignatureRequest.objects.get())
        return render(*args, **kwargs)

    monkeypatch.setattr(signatures, "render_html_to_pdf", ask_another_code_meanwhile)
    response = sign(url, code=old)

    assert (response.status_code, response.data["field"]) == (400, "code")
    assert DocumentSignatureRequest.objects.get().status == Status.PENDING


def test_changed_file_is_not_signed(clinic):
    url = link(clinic)
    open_and_get_code(url)
    path = clinic["document"].pdf_file.path
    with open(path, "ab") as handle:
        handle.write(b"%alterado")

    assert sign(url).status_code == 400
    assert DocumentSignatureRequest.objects.get().status == Status.PENDING


def test_signing_twice_does_not_change_the_first(clinic):
    url = link(clinic)
    open_and_get_code(url)
    code = last_code()
    sign(url, code=code)
    first = DocumentSignatureRequest.objects.get()

    assert sign(url, code=code, name="Outra Pessoa Fictícia").status_code == 200

    again = DocumentSignatureRequest.objects.get()
    assert (again.signed_name, again.signed_at) == (first.signed_name, first.signed_at)
    assert ask(clinic).status_code == 409


# ── Recusar, cancelar e vencer ───────────────────────────────────────────────


def test_person_can_decline_with_a_reason(clinic):
    url = link(clinic)

    response = APIClient().post(f"{url}decline-signature/", {"reason": "Quero conversar antes."}, format="json")

    assert response.data["signature"]["state"] == "declined"
    signature = listed(clinic)["signature"]
    assert (signature["status"], signature["decline_reason"]) == ("declined", "Quero conversar antes.")
    assert GeneratedDocument.objects.get().signed_at is None
    # Depois da conversa, dá para pedir de novo.
    assert ask(clinic).status_code == 200


def test_team_can_cancel_and_the_link_stops_working(clinic):
    url = link(clinic)

    assert clinic["client"].post(f"{clinic['url']}cancel-signature/").status_code == 200

    assert APIClient().get(url).status_code == 404
    assert listed(clinic)["signature"] is None


def test_archiving_cancels_the_pending_request(clinic):
    url = link(clinic)
    clinic["client"].post(f"{clinic['url']}archive/")
    assert APIClient().get(url).status_code == 404


def test_expired_request_cannot_be_signed(clinic):
    url = link(clinic)
    open_and_get_code(url)
    DocumentSignatureRequest.objects.update(expires_at=timezone.now() - timedelta(minutes=1))

    assert APIClient().get(url).data["signature"]["state"] == "expired"
    assert sign(url).status_code == 400
    assert listed(clinic)["signature"]["status"] == "expired"
    assert ask(clinic).status_code == 200


# ── Acesso ───────────────────────────────────────────────────────────────────


def test_other_people_cannot_ask_or_cancel(clinic):
    stranger = make_user("fora@example.test", "Fora Fictícia")
    other = make_organization(stranger, "outra-clinica-assinatura")
    colleague = make_user("colega@example.test", "Colega Fictícia")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST, default=True)
    desk = make_user("recepcao.assina@example.test", "Recepção Fictícia")
    add_member(clinic["organization"], desk, OrganizationMembership.Role.RECEPTIONIST, default=True)

    for client in (client_for(stranger, other), client_for(colleague, clinic["organization"]),
                   client_for(desk, clinic["organization"])):
        for action in ("request-signature", "cancel-signature"):
            assert client.post(f"{clinic['url']}{action}/").status_code in {403, 404}
    assert not DocumentSignatureRequest.objects.exists()


def test_a_document_link_does_not_sign(clinic):
    shared = clinic["client"].post(f"{clinic['url']}share-link/").data["url"].rsplit("/", 1)[1]
    link(clinic)
    url = f"{PUBLIC}{shared}/"
    assert APIClient().get(f"{url}signature-document/").status_code == 404
    assert APIClient().post(f"{url}signature-code/").status_code == 400


# ── Portal e lembretes ───────────────────────────────────────────────────────


def test_portal_lists_the_pending_signature_and_then_the_document(clinic):
    link(clinic)
    session, _ = PatientPortalAccess.issue(
        patient=clinic["patient"], kind=PatientPortalAccess.Kind.SESSION, ttl=timedelta(hours=1)
    )
    [pending] = overview(session)["signatures"]
    path = action_link(session, kind="signature", item_id=pending["id"])
    url = f"{PUBLIC}{path.rsplit('/', 1)[1]}/"
    open_and_get_code(url)
    assert sign(url).status_code == 200

    data = overview(session)
    assert data["signatures"] == []
    assert [item["id"] for item in data["documents"]] == [clinic["document"].pk]


def test_reminder_only_goes_to_who_was_asked_to_sign(clinic):
    from apps.communications.models import CommunicationAutomation
    from apps.communications.services import ensure_default_automations

    ensure_default_automations(clinic["therapist"], organization=clinic["organization"])
    CommunicationAutomation.objects.filter(event_type="document.signature_requested").update(is_active=True)
    old = timezone.now() - timedelta(hours=30)
    GeneratedDocument.objects.update(created_at=old)
    assert schedule_operational_automations()["documents"] == 0

    link(clinic)
    DocumentSignatureRequest.objects.update(created_at=old)
    assert schedule_operational_automations()["documents"] == 1
    assert schedule_operational_automations()["documents"] == 0


def test_guardian_gets_the_reminder_with_the_own_name(clinic):
    from apps.communications.models import CommunicationAutomation
    from apps.communications.services import ensure_default_automations

    patient = clinic["patient"]
    patient.birth_date = date.today() - timedelta(days=365 * 10)
    patient.guardian_name = "Rosa Responsável"
    patient.guardian_email = "rosa@example.test"
    patient.save()
    ensure_default_automations(clinic["therapist"], organization=clinic["organization"])
    CommunicationAutomation.objects.filter(event_type="document.signature_requested").update(is_active=True)
    link(clinic)
    DocumentSignatureRequest.objects.update(created_at=timezone.now() - timedelta(hours=30))

    assert schedule_operational_automations()["documents"] == 1

    message = Communication.objects.get()
    assert message.recipients.get().destination == "rosa@example.test"
    assert "Rosa" in message.body and patient.full_name not in message.body
