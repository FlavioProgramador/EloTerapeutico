"""Portal do paciente: entrada por link mágico e um resumo do que é dele.

Regras:
- pedir o link responde sempre igual, exista ou não o e-mail (sem enumeração);
- o link vale 20 minutos e uma vez; a sessão, 12 horas;
- a sessão é de um cadastro (um paciente, uma organização) e só enxerga dele;
- documentos e formulários aparecem só quando a clínica já os enviou;
- cada ação devolve um link público dos que já existem (pagar, responder a
  sessão, formulário, documento), emitido na hora e conferido no backend.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone

from apps.core.public_errors import PublicPermissionDenied

from ..models import PatientPortalAccess, PublicCommunicationActionToken
from ..models.portal import hash_token

logger = logging.getLogger(__name__)

LINK_TTL = timedelta(minutes=20)
SESSION_TTL = timedelta(hours=12)
MAX_PATIENTS_PER_EMAIL = 5
EMAIL_REQUESTS_PER_WINDOW = 3
EMAIL_WINDOW_SECONDS = 15 * 60
UPCOMING_DAYS = 90


# --- Entrada --------------------------------------------------------------------


def request_access(email: str) -> None:
    """Manda o link de entrada para cada cadastro com este e-mail. Silencioso por desenho."""

    from apps.patients.models import Patient

    email = (email or "").strip().lower()
    if not email:
        return
    # Limite por e-mail além do limite por IP da view: evita encher a caixa de alguém.
    key = f"patient-portal:link:{hash_token(email)[:24]}"
    try:
        count = cache.incr(key)
    except ValueError:
        cache.set(key, 1, timeout=EMAIL_WINDOW_SECONDS)
        count = 1
    if count > EMAIL_REQUESTS_PER_WINDOW:
        return
    patients = (
        Patient.objects.filter(email__iexact=email)
        .select_related("organization", "therapist")
        .order_by("pk")[:MAX_PATIENTS_PER_EMAIL]
    )
    for patient in patients:
        _, raw = PatientPortalAccess.issue(patient=patient, kind=PatientPortalAccess.Kind.LINK, ttl=LINK_TTL)
        _send_link(patient, raw)


def _send_link(patient, raw: str) -> None:
    from ..models import Communication
    from .creation import create_communication

    link = f"{settings.FRONTEND_URL.rstrip('/')}/portal/entrar?token={raw}"
    clinic = patient.organization.name or "a clínica"
    first_name = (patient.display_name or patient.full_name or "").split(" ")[0]
    body = (
        f"Olá, {first_name}.\n\nUse o link abaixo para entrar no seu espaço com {clinic}. "
        f"Ele vale por 20 minutos e funciona uma vez só:\n{link}\n\n"
        "Se não foi você que pediu, ignore esta mensagem: ninguém entra sem este link."
    )
    try:
        with transaction.atomic():
            create_communication(
                owner=patient.therapist,
                created_by=None,
                channel=Communication.Channel.EMAIL,
                category=Communication.Category.PATIENT_MESSAGE,
                organization=patient.organization,
                patient=patient,
                subject=f"Seu acesso a {clinic}",
                body=body,
                idempotency_key=f"patient-portal-link:{hash_token(raw)[:32]}",
                source_event="patient_portal.link",
                source_object_type="patients.Patient",
                source_object_id=str(patient.pk),
            )
    except Exception as exc:  # canal de e-mail desligado, limite do plano etc.
        logger.info("patient_portal_link_email_skipped", extra={"reason": exc.__class__.__name__})


@transaction.atomic
def exchange_link(raw: str) -> tuple[PatientPortalAccess, str]:
    """Troca o link (uso único) por uma sessão."""

    link = PatientPortalAccess.active(raw, kind=PatientPortalAccess.Kind.LINK)
    if link is None or link.used_at is not None:
        raise PublicPermissionDenied("Este link de acesso expirou ou já foi usado. Peça um novo.")
    link = PatientPortalAccess.objects.select_for_update().get(pk=link.pk)
    if link.used_at is not None:
        raise PublicPermissionDenied("Este link de acesso expirou ou já foi usado. Peça um novo.")
    link.used_at = timezone.now()
    link.save(update_fields=["used_at"])
    return PatientPortalAccess.issue(patient=link.patient, kind=PatientPortalAccess.Kind.SESSION, ttl=SESSION_TTL)


def session_for(raw: str) -> PatientPortalAccess:
    session = PatientPortalAccess.active(raw, kind=PatientPortalAccess.Kind.SESSION)
    if session is None:
        raise PublicPermissionDenied("Sua sessão terminou. Entre de novo pelo link no e-mail.")
    now = timezone.now()
    if session.last_seen_at is None or now - session.last_seen_at > timedelta(minutes=5):
        PatientPortalAccess.objects.filter(pk=session.pk).update(last_seen_at=now)
    return session


def end_session(raw: str) -> None:
    PatientPortalAccess.objects.filter(
        token_hash=hash_token(raw or ""), kind=PatientPortalAccess.Kind.SESSION, revoked_at__isnull=True
    ).update(revoked_at=timezone.now())


# --- Resumo ---------------------------------------------------------------------------


def _appointments(patient):
    from apps.scheduling.models import Appointment

    now = timezone.now()
    return (
        Appointment.objects.filter(
            organization=patient.organization,
            patient=patient,
            status__in=(Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED),
            start_time__gte=now,
            start_time__lte=now + timedelta(days=UPCOMING_DAYS),
        )
        .select_related("therapist")
        .order_by("start_time")[:20]
    )


def _charges(patient):
    from apps.finances.models import FinancialTransaction

    return (
        FinancialTransaction.objects.filter(
            organization=patient.organization,
            patient=patient,
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            payment_status__in=[
                FinancialTransaction.PaymentStatus.PENDING,
                FinancialTransaction.PaymentStatus.PARTIAL,
            ],
        )
        .select_related("appointment")
        .order_by("due_date", "pk")[:30]
    )


def _shared_documents(patient):
    from django.db.models import Q

    from apps.documents.models import GeneratedDocument

    return (
        GeneratedDocument.objects.filter(
            organization=patient.organization,
            patient=patient,
            status=GeneratedDocument.Status.COMPLETED,
        )
        # Já enviado pela clínica ou assinado por aqui.
        .filter(
            Q(communication_tokens__purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS)
            | Q(signed_at__isnull=False)
        )
        .exclude(pdf_file="")
        .distinct()
        .order_by("-created_at")[:30]
    )


def _pending_signatures(patient):
    """Pedidos em aberto para o próprio paciente; o do responsável vai só ao e-mail do responsável."""

    from apps.documents.models import DocumentSignatureRequest

    return (
        DocumentSignatureRequest.objects.filter(
            organization=patient.organization,
            document__patient=patient,
            status=DocumentSignatureRequest.Status.PENDING,
            signer_role=DocumentSignatureRequest.SignerRole.PATIENT,
            expires_at__gt=timezone.now(),
        )
        .select_related("document", "document__owner")
        .order_by("-pk")[:20]
    )


def _pending_forms(patient):
    from apps.forms.models import FormSubmission

    return (
        FormSubmission.objects.filter(
            organization=patient.organization,
            patient=patient,
            status=FormSubmission.Status.DRAFT,
            communication_tokens__purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS,
        )
        .select_related("form")
        .distinct()
        .order_by("-pk")[:20]
    )


def answer_task(session: PatientPortalAccess, *, task_id: int, done: bool, comment: str) -> None:
    from apps.records.services.patient_tasks import respond

    respond(patient=session.patient, task_id=task_id, done=done, comment=comment)


def overview(session: PatientPortalAccess) -> dict[str, object]:
    from apps.finances.services.online_payments import active_account, charge_title
    from apps.records.services.patient_tasks import portal_tasks
    from apps.scheduling.services.portal_booking import booking_overview, booking_requests

    patient = session.patient
    can_pay_online = active_account(patient.organization) is not None
    return {
        "clinic_name": patient.organization.name,
        "first_name": (patient.display_name or patient.full_name or "").split(" ")[0],
        "session_expires_at": session.expires_at,
        "appointments": [
            {
                "id": item.pk,
                "start_time": item.start_time,
                "end_time": item.end_time,
                "therapist": item.therapist.full_name,
                "modality": item.modality,
                "modality_display": item.get_modality_display(),
                "status": item.status,
                "patient_response": item.patient_response,
            }
            for item in _appointments(patient)
        ],
        "charges": [
            {
                "id": item.pk,
                "title": charge_title(item),
                "amount": str(item.outstanding_amount),
                "due_date": item.due_date,
                "is_overdue": bool(item.due_date and item.due_date < timezone.localdate()),
                "can_pay_online": can_pay_online,
            }
            for item in _charges(patient)
        ],
        "documents": [
            {"id": item.pk, "title": item.title, "created_at": item.created_at} for item in _shared_documents(patient)
        ],
        # Nulo quando quem atende o paciente não tem agenda online aberta.
        "booking": booking_overview(patient),
        "booking_requests": booking_requests(patient),
        "tasks": [
            {
                "id": item.pk,
                "title": item.title,
                "instructions": item.instructions,
                "due_date": item.due_date,
                "done": item.status == item.Status.DONE,
                "comment": item.comment,
            }
            for item in portal_tasks(patient)
        ],
        "signatures": [
            {"id": item.pk, "title": item.document.title, "expires_at": item.expires_at}
            for item in _pending_signatures(patient)
        ],
        "forms": [{"id": item.pk, "title": item.form.name} for item in _pending_forms(patient)],
    }


# --- Ações ----------------------------------------------------------------------------


def _path(raw: str) -> str:
    return f"/comunicacoes/acao/{raw}"


def action_link(session: PatientPortalAccess, *, kind: str, item_id: int) -> str:
    """Link público para a ação pedida, só para itens deste paciente."""

    from apps.communications.services.public_actions import _appointment_link_ttl_hours

    patient = session.patient
    if kind == "appointment":
        appointment = next((item for item in _appointments(patient) if item.pk == item_id), None)
        if appointment is None:
            raise ValidationError("Sessão não encontrada.")
        _, raw = PublicCommunicationActionToken.issue(
            owner=appointment.therapist,
            patient=patient,
            appointment=appointment,
            purpose=PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT,
            ttl_hours=_appointment_link_ttl_hours(appointment),
            metadata={"source": "patient_portal"},
        )
        return _path(raw)
    if kind == "charge":
        from apps.finances.services.online_payments import active_account

        charge = next((item for item in _charges(patient) if item.pk == item_id), None)
        if charge is None:
            raise ValidationError("Cobrança não encontrada ou já paga.")
        if active_account(patient.organization) is None:
            raise ValidationError("O pagamento online não está disponível. Fale com a clínica.")
        _, raw = PublicCommunicationActionToken.issue(
            owner=charge.therapist,
            patient=patient,
            purpose=PublicCommunicationActionToken.Purpose.PAYMENT,
            ttl_hours=24,
            metadata={"transaction_id": charge.pk, "source": "patient_portal"},
        )
        return _path(raw)
    if kind == "document":
        document = next((item for item in _shared_documents(patient) if item.pk == item_id), None)
        if document is None:
            raise ValidationError("Documento não encontrado.")
        _, raw = PublicCommunicationActionToken.issue(
            owner=document.owner,
            patient=patient,
            document=document,
            purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS,
            ttl_hours=1,
            metadata={"source": "patient_portal"},
        )
        return _path(raw)
    if kind == "signature":
        from apps.documents.services.signatures import issue_signature_token

        request = next((item for item in _pending_signatures(patient) if item.pk == item_id), None)
        if request is None:
            raise ValidationError("Este documento não está mais aguardando assinatura.")
        return _path(issue_signature_token(request, ttl_hours=24))
    if kind == "form":
        submission = next((item for item in _pending_forms(patient) if item.pk == item_id), None)
        if submission is None:
            raise ValidationError("Formulário não encontrado ou já respondido.")
        _, raw = PublicCommunicationActionToken.issue(
            owner=submission.owner,
            patient=patient,
            form_submission=submission,
            purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS,
            ttl_hours=24,
            metadata={"source": "patient_portal"},
        )
        return _path(raw)
    raise ValidationError("Ação desconhecida.")
