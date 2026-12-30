from __future__ import annotations

import logging
import math

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.organizations.permissions import front_desk_q

from ..models import PublicCommunicationActionToken
from .automations import cancel_pending_for_source

logger = logging.getLogger(__name__)

APPOINTMENT_LINK_MIN_TTL_HOURS = 72
APPOINTMENT_LINK_MAX_TTL_HOURS = 24 * 90


def _appointment_link_ttl_hours(appointment) -> int:
    """Validade dos links até o horário da sessão.

    Os lembretes são renderizados quando a consulta é marcada; com validade
    fixa de 72 horas, o link do lembrete de véspera de uma sessão marcada com
    uma semana de antecedência já chegava vencido.
    """

    start_time = getattr(appointment, "start_time", None)
    if start_time is None:
        return APPOINTMENT_LINK_MIN_TTL_HOURS
    hours_until_start = math.ceil(
        (start_time - timezone.now()).total_seconds() / 3600
    )
    return min(
        max(hours_until_start, APPOINTMENT_LINK_MIN_TTL_HOURS),
        APPOINTMENT_LINK_MAX_TTL_HOURS,
    )


def issue_appointment_action_links(owner, patient, appointment) -> dict[str, str]:
    frontend_url = settings.FRONTEND_URL.rstrip("/")
    ttl_hours = _appointment_link_ttl_hours(appointment)
    result = {}
    purposes = {
        "confirmation_link": PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT,
        "cancellation_link": PublicCommunicationActionToken.Purpose.CANCEL_REQUEST,
        "reschedule_link": PublicCommunicationActionToken.Purpose.RESCHEDULE_REQUEST,
    }
    for variable, purpose in purposes.items():
        _, raw = PublicCommunicationActionToken.issue(
            owner=owner,
            patient=patient,
            appointment=appointment,
            purpose=purpose,
            ttl_hours=ttl_hours,
        )
        result[variable] = f"{frontend_url}/comunicacoes/acao/{raw}"
    return result


def issue_form_access_link(owner, patient, submission) -> str:
    frontend_url = settings.FRONTEND_URL.rstrip("/")
    _, raw = PublicCommunicationActionToken.issue(
        owner=owner,
        patient=patient,
        form_submission=submission,
        purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS,
        ttl_hours=168,
    )
    return f"{frontend_url}/comunicacoes/acao/{raw}"


def issue_document_access_link(owner, patient, document) -> str:
    frontend_url = settings.FRONTEND_URL.rstrip("/")
    _, raw = PublicCommunicationActionToken.issue(
        owner=owner,
        patient=patient,
        document=document,
        purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS,
        ttl_hours=72,
    )
    return f"{frontend_url}/comunicacoes/acao/{raw}"


# Baixar de novo dentro da validade (celular trocado, arquivo perdido), mas com teto:
# um link vazado não vira download sem fim.
DOCUMENT_MAX_DOWNLOADS = 10


def _downloads(token) -> int:
    value = (token.metadata or {}).get("downloads", 0)
    return value if isinstance(value, int) else 0


def document_download_token(raw_token: str) -> PublicCommunicationActionToken | None:
    """Link de documento ainda utilizável; registra o download (o primeiro marca ``used_at``)."""

    token = PublicCommunicationActionToken.resolve(raw_token)
    if token is None or token.purpose != PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS:
        return None
    document = token.document
    if document is None or document.status != document.Status.COMPLETED or not document.pdf_file:
        return None
    downloads = _downloads(token)
    if downloads >= DOCUMENT_MAX_DOWNLOADS:
        return None
    token.metadata = {**(token.metadata or {}), "downloads": downloads + 1}
    token.used_at = token.used_at or timezone.now()
    token.save(update_fields=["metadata", "used_at"])
    return token


def public_action_context(raw_token: str) -> dict[str, object] | None:
    token = PublicCommunicationActionToken.resolve(raw_token)
    if token is None:
        return None
    payload: dict[str, object] = {
        "status": "valid",
        "purpose": token.purpose,
        "clinic_name": token.owner.clinic_name or "Elo Terapêutico",
        "expires_at": token.expires_at,
    }
    if (
        token.purpose == PublicCommunicationActionToken.Purpose.FORM_ACCESS
        and token.form_submission_id
    ):
        submission = token.form_submission
        if submission.status != submission.Status.DRAFT:
            return None
        payload["clinic_name"] = submission.organization.name
        payload["form"] = {
            "name": submission.form.name,
            "description": submission.form.description,
            "fields": [
                {
                    "id": field.pk,
                    "type": field.type,
                    "label": field.label,
                    "placeholder": field.placeholder,
                    "help_text": field.help_text,
                    "required": field.required,
                    "config": field.config,
                }
                for field in submission.form.fields.filter(
                    is_visible=True, removed_at__isnull=True
                ).order_by("order", "id")
            ],
        }
    elif (
        token.purpose == PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS
        and token.document_id
    ):
        document = token.document
        if document.status != document.Status.COMPLETED or not document.pdf_file:
            return None
        if _downloads(token) >= DOCUMENT_MAX_DOWNLOADS:
            return None
        payload["document"] = {"name": document.title}
    elif token.purpose in APPOINTMENT_PURPOSES and token.appointment_id:
        payload["appointment"] = _appointment_payload(token)
    elif token.purpose == PublicCommunicationActionToken.Purpose.WAITLIST_OFFER:
        from apps.scheduling.services.waitlist import offer_for_token, offer_payload

        offer = offer_for_token(token)
        if offer is None:
            return None
        payload["offer"] = offer_payload(offer)
    elif token.purpose == PublicCommunicationActionToken.Purpose.PAYMENT:
        from apps.finances.services.online_payments import payment_page_payload, transaction_for_token

        charge = transaction_for_token(token)
        if charge is None:
            return None
        payload["clinic_name"] = charge.organization.name or payload["clinic_name"]
        payload["payment"] = payment_page_payload(charge)
    elif token.purpose == PublicCommunicationActionToken.Purpose.DOCUMENT_SIGNATURE:
        from apps.documents.services.signatures import request_for_token, signature_payload

        signature = request_for_token(token)
        if signature is None:
            return None
        payload["clinic_name"] = signature.organization.name or payload["clinic_name"]
        payload["signature"] = signature_payload(signature)
    return payload


def handle_payment_action(raw_token: str, action: str) -> dict[str, object]:
    """Paciente abre o checkout ("pay") ou volta dele ("payment-status")."""

    from apps.finances.services.online_payments import (
        payment_page_payload,
        start_checkout,
        sync_transaction,
        transaction_for_token,
    )

    token = PublicCommunicationActionToken.resolve(raw_token)
    if token is None or token.purpose != PublicCommunicationActionToken.Purpose.PAYMENT:
        raise ValidationError("Não foi possível validar esta ação.")
    charge = transaction_for_token(token)
    if charge is None:
        raise ValidationError("Não foi possível validar esta ação.")
    if action == "pay":
        return {"status": "success", "checkout_url": start_checkout(financial_transaction=charge)}
    if action == "payment-status":
        sync_transaction(charge)
        charge.refresh_from_db()
        return {"status": "success", "payment": payment_page_payload(charge)}
    raise ValidationError("Não foi possível validar esta ação.")


def handle_waitlist_action(raw_token: str, action: str) -> dict[str, object]:
    """Paciente aceita ou recusa a vaga oferecida pela lista de espera."""

    from apps.scheduling.models import WaitlistOffer
    from apps.scheduling.services.waitlist import accept_offer, decline_offer, offer_for_token

    token = PublicCommunicationActionToken.resolve(raw_token)
    if token is None or token.purpose != PublicCommunicationActionToken.Purpose.WAITLIST_OFFER:
        raise ValidationError("Não foi possível validar esta ação.")
    offer = offer_for_token(token)
    if offer is None:
        raise ValidationError("Não foi possível validar esta ação.")
    if action == "accept-offer":
        offer = accept_offer(offer)
    elif action == "decline-offer":
        offer = decline_offer(offer)
    else:
        raise ValidationError("Não foi possível validar esta ação.")
    return {
        "status": "success",
        "action": action,
        # "taken": outra pessoa confirmou antes; a página explica com calma.
        "offer_status": offer.status if offer.status != WaitlistOffer.Status.PENDING else "pending",
        "clinic_name": token.owner.clinic_name or "Elo Terapêutico",
    }


SIGNATURE_ACTIONS = {"signature-code", "sign", "decline-signature"}


def handle_signature_action(raw_token: str, action: str, data: dict, request=None) -> dict[str, object]:
    """Quem recebeu o pedido solicita o código, assina ou recusa."""

    from apps.documents.services import signatures

    signature = signatures.request_for_token(PublicCommunicationActionToken.resolve(raw_token))
    if signature is None:
        raise ValidationError("Este link é inválido ou expirou.")
    if action == "signature-code":
        signatures.send_code(signature)
        return {"status": "success", "minutes": signatures.CODE_MINUTES}
    if action == "sign":
        signature = signatures.sign(
            signature,
            name=str(data.get("name") or ""),
            cpf=str(data.get("cpf") or ""),
            code=str(data.get("code") or ""),
            accepted=data.get("accepted") is True,
            drawing=data.get("drawing"),
            request=request,
        )
    elif action == "decline-signature":
        signature = signatures.decline(signature, reason=str(data.get("reason") or ""), request=request)
    else:
        raise ValidationError("Não foi possível validar esta ação.")
    return {"status": "success", "signature": signatures.signature_payload(signature)}


@transaction.atomic
def submit_public_form(
    raw_token: str,
    answers: dict[str, object],
) -> dict[str, object]:
    from apps.forms.models import FieldType, FormAnswer, FormSubmission
    from apps.forms.services.answers import FormAnswerError, clean_answer, is_empty

    token = PublicCommunicationActionToken.resolve(raw_token)
    if (
        token is None
        or token.purpose != PublicCommunicationActionToken.Purpose.FORM_ACCESS
    ):
        raise ValidationError("Não foi possível validar esta ação.")
    if token.form_submission_id is None:
        raise ValidationError("Não foi possível validar esta ação.")
    # Trava o envio: dois toques no botão não gravam duas vezes.
    submission = FormSubmission.objects.select_for_update().get(pk=token.form_submission_id)
    if submission.status != submission.Status.DRAFT:
        raise ValidationError("Não foi possível validar esta ação.")
    # A clínica pode editar com o paciente respondendo: resposta de pergunta apagada é
    # ignorada, e a de pergunta retirada (que existia quando ele abriu) é guardada.
    for field in submission.form.fields.exclude(type=FieldType.HEADING).order_by("order", "id"):
        raw_value = answers.get(str(field.pk))
        if is_empty(raw_value):
            if field.required and field.is_visible and field.removed_at is None:
                raise FormAnswerError("Esta pergunta precisa de resposta.", field.pk)
            continue
        if not field.is_visible:
            continue
        FormAnswer.objects.update_or_create(
            submission=submission,
            field=field,
            defaults={"value": clean_answer(field, raw_value)},
        )
    now = timezone.now()
    submission.status = submission.Status.SUBMITTED
    submission.submitted_at = now
    submission.submitted_by = None
    submission.save(
        update_fields=["status", "submitted_at", "submitted_by", "updated_at"]
    )
    from apps.forms.services.scales import apply_score

    apply_score(submission)
    token.used_at = now
    token.save(update_fields=["used_at"])
    from apps.forms.selectors import forms_for_user

    from .notifications import create_notification

    # Abre o painel de respostas quando quem enviou enxerga o formulário na lista;
    # senão, o prontuário, onde a resposta também aparece.
    sees_form = forms_for_user(user=token.owner, organization=submission.organization).filter(
        pk=submission.form_id
    )
    if sees_form.exists():
        internal_url = f"/dashboard/formularios?respostas={submission.form_id}"
    elif submission.patient_id:
        internal_url = f"/dashboard/records/{submission.patient_id}?tab=forms"
    else:
        internal_url = "/dashboard/formularios"
    create_notification(
        organization=submission.organization,
        owner=token.owner,
        recipient=token.owner,
        title="Formulário respondido",
        message="Um paciente respondeu um formulário. A resposta está entre as novas para revisar.",
        event_type="forms.submitted",
        category="forms",
        priority="normal",
        internal_url=internal_url,
        action_label="Ver respostas",
        deduplication_key=f"form-submitted:{submission.pk}",
    )
    cancel_pending_for_source(
        owner=token.owner,
        organization=submission.organization,
        source_event_prefix="form.",
        source_object_type="forms.FormSubmission",
        source_object_id=str(submission.pk),
    )
    return {
        "status": "success",
        "action": "form-submit",
        "clinic_name": submission.organization.name,
    }


APPOINTMENT_ACTIONS = {
    "confirm": PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT,
    "cancel-request": PublicCommunicationActionToken.Purpose.CANCEL_REQUEST,
    "reschedule-request": PublicCommunicationActionToken.Purpose.RESCHEDULE_REQUEST,
}
APPOINTMENT_PURPOSES = set(APPOINTMENT_ACTIONS.values())
# O link de confirmação é o link de resposta: dele o paciente confirma, avisa
# que não vai ou pede para remarcar, e pode mudar de ideia até a sessão.
RESPONSE_PURPOSE = PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT
OPEN_STATUSES = {"scheduled", "confirmed"}
NOTE_MAX_LENGTH = 300


def _actions_for(token) -> list[str]:
    if token.purpose == RESPONSE_PURPOSE:
        return list(APPOINTMENT_ACTIONS)
    return [action for action, purpose in APPOINTMENT_ACTIONS.items() if purpose == token.purpose]


def _appointment_open(appointment) -> bool:
    return appointment.status in OPEN_STATUSES and appointment.start_time > timezone.now()


def _appointment_payload(token) -> dict[str, object]:
    appointment = token.appointment
    local_start = timezone.localtime(appointment.start_time)
    therapist = appointment.therapist
    patient_name = (getattr(appointment.patient, "display_name", "") or "").strip()
    return {
        "start_time": local_start.isoformat(),
        "end_time": timezone.localtime(appointment.end_time).isoformat(),
        "modality": appointment.modality,
        "modality_display": appointment.get_modality_display(),
        "therapist_name": (getattr(therapist, "full_name", "") or "").strip(),
        # Só o primeiro nome, para a pessoa reconhecer que o link é dela.
        "patient_first_name": patient_name.split()[0] if patient_name else "",
        "status": appointment.status,
        "response": appointment.patient_response,
        "response_at": appointment.patient_response_at,
        "can_respond": _appointment_open(appointment),
        "actions": _actions_for(token),
    }


def handle_public_action(raw_token: str, action: str, note: str = ""):
    token = PublicCommunicationActionToken.resolve(raw_token)
    if token is None or token.appointment_id is None:
        raise ValidationError("Não foi possível validar esta ação.")
    if action not in _actions_for(token):
        raise ValidationError("Não foi possível validar esta ação.")
    from apps.scheduling.models import Appointment

    with transaction.atomic():
        appointment = (
            Appointment.objects.select_for_update()
            .select_related("organization", "therapist")
            .get(pk=token.appointment_id)
        )
        if not _appointment_open(appointment):
            raise ValidationError("Esta sessão não pode mais receber respostas.")
        response = {
            "confirm": Appointment.PatientResponse.CONFIRMED,
            "cancel-request": Appointment.PatientResponse.CANCEL_REQUESTED,
            "reschedule-request": Appointment.PatientResponse.RESCHEDULE_REQUESTED,
        }[action]
        changed = appointment.patient_response != response
        now = timezone.now()
        appointment.patient_response = response
        appointment.patient_response_at = now
        appointment.patient_response_note = (note or "").strip()[:NOTE_MAX_LENGTH]
        fields = ["patient_response", "patient_response_at", "patient_response_note", "updated_at"]
        if response == Appointment.PatientResponse.CONFIRMED:
            appointment.status = Appointment.Status.CONFIRMED
            fields.append("status")
        elif appointment.status == Appointment.Status.CONFIRMED:
            # Quem confirmou e depois avisou que não vai deixa de estar confirmado.
            appointment.status = Appointment.Status.SCHEDULED
            fields.append("status")
        appointment.save(update_fields=fields)

        if token.purpose != RESPONSE_PURPOSE:
            # Links antigos, de uma ação só, continuam valendo uma vez.
            token.used_at = now
            token.save(update_fields=["used_at"])
        if changed:
            transaction.on_commit(
                lambda: _notify_team(appointment=appointment, response=response, token=token)
            )
            if response == Appointment.PatientResponse.CANCEL_REQUESTED:
                from .whatsapp import alert_clinic_of_absence

                transaction.on_commit(lambda: alert_clinic_of_absence(appointment))
    return {
        "status": "success",
        "action": action,
        "response": response,
        "clinic_name": token.owner.clinic_name or "Elo Terapêutico",
    }


def _notify_team(*, appointment, response: str, token) -> None:
    """Avisa o terapeuta e quem cuida da agenda (dono, admin e recepção).

    A mensagem não traz nome do paciente nem o recado: isso fica na agenda,
    para quem tem acesso a ela.
    """

    from apps.organizations.models import OrganizationMembership
    from apps.scheduling.models import Appointment

    from .notifications import create_notification
    from .system_notifications import appointment_agenda_url

    titles: dict[str, tuple[str, str, str]] = {
        Appointment.PatientResponse.CONFIRMED: (
            "Sessão confirmada pelo paciente",
            "appointment.confirmed_by_patient",
            "normal",
        ),
        Appointment.PatientResponse.CANCEL_REQUESTED: (
            "Paciente avisou que não vai",
            "appointment.cancel_requested",
            "high",
        ),
        Appointment.PatientResponse.RESCHEDULE_REQUESTED: (
            "Paciente pediu para remarcar",
            "appointment.reschedule_requested",
            "high",
        ),
    }
    title, event_type, priority = titles[response]
    local_start = timezone.localtime(appointment.start_time)
    recipients = {token.owner_id: token.owner}
    if appointment.therapist_id:
        recipients[appointment.therapist_id] = appointment.therapist
    desk = OrganizationMembership.objects.select_related("user").filter(
        front_desk_q(),
        organization=appointment.organization,
        status=OrganizationMembership.Status.ACTIVE,
    )
    for membership in desk:
        recipients.setdefault(membership.user_id, membership.user)
    answered_at = appointment.patient_response_at.isoformat()
    for recipient in recipients.values():
        try:
            create_notification(
                organization=appointment.organization,
                owner=token.owner,
                recipient=recipient,
                title=title,
                message=(
                    "Resposta registrada pelo link enviado ao paciente para a sessão de "
                    f"{local_start:%d/%m} às {local_start:%H:%M}."
                ),
                event_type=event_type,
                category="agenda",
                priority=priority,
                internal_url=appointment_agenda_url(appointment),
                action_label="Abrir agenda",
                metadata={"source": "public_link"},
                deduplication_key=f"{event_type}:{appointment.pk}:{answered_at}:{recipient.pk}",
            )
        except Exception:  # aviso que falha não desfaz a resposta do paciente
            logger.warning("patient_response_notification_failed", exc_info=True)
