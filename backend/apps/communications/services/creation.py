from __future__ import annotations

import logging
from collections.abc import Mapping

from django.core.exceptions import PermissionDenied, ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.public_errors import PublicPermissionDenied
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import has_capability, is_limited
from apps.users.services.email_verification import require_verified_email

from ..models import Communication, CommunicationChannelConfig, CommunicationRecipient
from ..validators import plain_text_to_safe_html
from .billing import enforce_communication_limit, get_plan_communication_entitlement
from .preferences import _resolve_recipient
from .privacy import CommunicationBlocked, _safe_variables
from .templates import build_default_variables, render_communication

logger = logging.getLogger(__name__)


def _resolve_organization(
    *,
    owner,
    organization=None,
    patient=None,
    appointment=None,
    form_submission=None,
    document=None,
    financial_transaction=None,
):
    candidates = [
        organization,
        getattr(patient, "organization", None),
        getattr(appointment, "organization", None),
        getattr(form_submission, "organization", None),
        getattr(document, "organization", None),
        getattr(financial_transaction, "organization", None),
    ]
    resolved = next((candidate for candidate in candidates if candidate is not None), None)
    if resolved is None:
        memberships = OrganizationMembership.objects.filter(
            user=owner,
            status=OrganizationMembership.Status.ACTIVE,
        ).select_related("organization")
        membership = memberships.filter(is_default=True).first()
        if membership is None:
            first_two = list(memberships[:2])
            membership = first_two[0] if len(first_two) == 1 else None
        resolved = membership.organization if membership is not None else None
    if resolved is None:
        raise ValidationError("Selecione uma organização.")
    membership = OrganizationMembership.objects.filter(
        organization=resolved,
        user=owner,
        status=OrganizationMembership.Status.ACTIVE,
    ).first()
    if not has_capability(membership, "communications.manage"):
        raise PublicPermissionDenied("Você não pode enviar comunicações nesta organização.")
    return resolved


TELEMEDICINE_INVITATION_EVENT = "telemedicine.invitation.created"


def _is_started_by_person(*, organization, created_by, appointment, source_event: str) -> bool:
    """Alguém da equipe decidiu mandar esta mensagem, e não a agenda ou o próprio paciente.

    Ficam de fora a resposta a um pedido de horário feito pelo paciente e a atualização
    (remarcação, cancelamento, lembrete) de um convite de atendimento online que o paciente
    já recebeu: segurar essas deixaria a pessoa com a informação antiga. Convite na fila,
    com falha ou cancelado não conta, porque ninguém recebeu nada.
    """

    if created_by is None or source_event.startswith("agenda.online_booking_"):
        return False
    if source_event.startswith("telemedicine.") and appointment is not None:
        return not Communication.objects.filter(
            organization=organization,
            appointment=appointment,
            source_event=TELEMEDICINE_INVITATION_EVENT,
            sent_at__isnull=False,
        ).exists()
    return True


def _ensure_same_organization(organization, **relations):
    for field_name, relation in relations.items():
        if relation is not None and relation.organization_id != organization.pk:
            raise ValidationError(
                {field_name: "O recurso pertence a outra organização."}
            )


@transaction.atomic
def create_communication(
    *,
    owner,
    created_by,
    channel: str,
    category: str,
    organization=None,
    patient=None,
    appointment=None,
    form_submission=None,
    document=None,
    financial_transaction=None,
    template=None,
    subject: str = "",
    body: str = "",
    variables: Mapping[str, object] | None = None,
    scheduled_at=None,
    priority: str = Communication.Priority.NORMAL,
    recipient_type: str | None = None,
    idempotency_key: str,
    source_event: str = "",
    source_object_type: str = "",
    source_object_id: str = "",
    metadata: Mapping[str, object] | None = None,
    draft: bool = False,
    controlled_destination: str | None = None,
    booking_request=None,
    booking_interest=None,
    automated: bool = False,
):
    """Cria a comunicação. ``automated`` marca o que uma automação da clínica dispara sozinha."""

    if not idempotency_key:
        raise ValidationError("Idempotency key é obrigatória.")

    organization = _resolve_organization(
        owner=owner,
        organization=organization,
        patient=patient,
        appointment=appointment,
        form_submission=form_submission,
        document=document,
        financial_transaction=financial_transaction,
    )
    _ensure_same_organization(
        organization,
        patient=patient,
        appointment=appointment,
        form_submission=form_submission,
        document=document,
        financial_transaction=financial_transaction,
    )

    normalized_idempotency_key = idempotency_key[:160]
    existing = Communication.objects.filter(
        organization=organization,
        idempotency_key=normalized_idempotency_key,
    ).first()
    if existing is not None:
        return existing

    if (
        not draft
        and not automated
        and _is_started_by_person(
            organization=organization,
            created_by=created_by,
            appointment=appointment,
            source_event=source_event,
        )
    ):
        require_verified_email(created_by)

    if patient is not None and patient.therapist_id != owner.pk:
        membership = OrganizationMembership.objects.filter(
            organization=organization,
            user=owner,
            status=OrganizationMembership.Status.ACTIVE,
        ).first()
        if is_limited(membership, "communications"):
            raise ValidationError("Paciente inválido para este usuário.")
    if template is not None:
        if template.is_system_template:
            pass
        elif template.organization_id != organization.pk:
            raise ValidationError("Template pertence a outra organização.")

    if not draft:
        owner.__class__.objects.select_for_update().filter(pk=owner.pk).exists()
        enforce_communication_limit(owner, channel=channel)
        plan_entitlement = get_plan_communication_entitlement(owner)
        if plan_entitlement is not None:
            if channel == Communication.Channel.EMAIL and not plan_entitlement.email_enabled:
                raise PublicPermissionDenied("Seu plano atual não inclui comunicações por e-mail.")
            if channel == Communication.Channel.WHATSAPP and not plan_entitlement.whatsapp_enabled:
                raise PublicPermissionDenied("Seu plano atual não inclui WhatsApp Business.")
            if channel == Communication.Channel.SMS and not plan_entitlement.sms_enabled:
                raise PublicPermissionDenied("Seu plano atual não inclui SMS.")
        ensure_default_channels(owner, organization=organization)
        config = CommunicationChannelConfig.objects.filter(
            organization=organization,
            channel=channel,
        ).first()
        if (
            config is None
            or not config.is_active
            or config.connection_status
            != CommunicationChannelConfig.ConnectionStatus.CONFIGURED
        ):
            raise CommunicationBlocked("Este canal ainda não está configurado e ativo.")

    variables_payload: dict[str, object] = build_default_variables(
        owner,
        patient,
        appointment,
    )
    variables_payload.update(variables or {})
    if template is not None:
        subject, body, body_html, safe_variables = render_communication(
            template,
            variables_payload,
        )
        template_snapshot = {
            "id": template.pk,
            "name": template.name,
            "channel": template.channel,
            "subject_template": template.subject_template,
            "body_template": template.body_template,
        }
    else:
        if not body.strip():
            raise ValidationError("O conteúdo da comunicação é obrigatório.")
        body_html = plain_text_to_safe_html(body)
        safe_variables = _safe_variables(variables_payload)
        template_snapshot = {}
    if scheduled_at and scheduled_at <= timezone.now():
        raise ValidationError("A data de agendamento deve estar no futuro.")

    status = (
        Communication.Status.DRAFT
        if draft
        else (
            Communication.Status.SCHEDULED
            if scheduled_at
            else Communication.Status.QUEUED
        )
    )
    try:
        with transaction.atomic():
            communication = Communication.objects.create(
                organization=organization,
                owner=owner,
                created_by=created_by,
                patient=patient,
                appointment=appointment,
                form_submission=form_submission,
                document=document,
                financial_transaction=financial_transaction,
                channel=channel,
                category=category,
                status=status,
                priority=priority,
                subject=subject[:255],
                body=body,
                body_html=body_html,
                template=template,
                template_snapshot=template_snapshot,
                variables_snapshot=safe_variables,
                scheduled_at=scheduled_at,
                queued_at=(
                    timezone.now()
                    if status == Communication.Status.QUEUED
                    else None
                ),
                idempotency_key=normalized_idempotency_key,
                source_event=source_event[:80],
                source_object_type=source_object_type[:80],
                source_object_id=source_object_id[:80],
                metadata={
                    key: value
                    for key, value in (metadata or {}).items()
                    if key
                    in {
                        "internal_url",
                        "manual_opened_at",
                        "manual_confirmed_at",
                        "event_version",
                    }
                },
            )
            communication.full_clean()
    except IntegrityError:
        return Communication.objects.get(
            organization=organization,
            idempotency_key=normalized_idempotency_key,
        )

    recipient_data = _resolve_recipient(
        owner,
        patient,
        channel,
        recipient_type,
        controlled_destination=controlled_destination,
        booking_request=booking_request,
        booking_interest=booking_interest,
        category=category,
        organization=organization,
    )
    CommunicationRecipient.objects.create(
        communication=communication,
        patient=recipient_data["patient"],
        recipient_type=recipient_data["recipient_type"],
        name=recipient_data["name"],
        destination=recipient_data["destination"],
        destination_masked=recipient_data["destination_masked"],
        channel=channel,
        status=CommunicationRecipient.Status.READY,
    )
    logger.info(
        "communication_created",
        extra={
            "communication_id": communication.pk,
            "organization_id": str(organization.pk),
            "channel": channel,
            "status": status,
        },
    )
    return communication


def cancel_communication(communication, *, actor=None):
    if communication.status not in {
        Communication.Status.DRAFT,
        Communication.Status.SCHEDULED,
        Communication.Status.QUEUED,
        Communication.Status.FAILED,
    }:
        raise ValidationError("Esta comunicação não pode ser cancelada.")
    communication.status = Communication.Status.CANCELED
    communication.canceled_at = timezone.now()
    communication.save(update_fields=["status", "canceled_at", "updated_at"])
    return communication


def retry_communication(communication):
    if communication.status != Communication.Status.FAILED:
        raise ValidationError("Somente comunicações com falha podem ser reenfileiradas.")
    communication.status = Communication.Status.QUEUED
    communication.queued_at = timezone.now()
    communication.failed_at = None
    communication.processing_started_at = None
    communication.next_retry_at = timezone.now()
    communication.save(
        update_fields=[
            "status",
            "queued_at",
            "failed_at",
            "processing_started_at",
            "next_retry_at",
            "updated_at",
        ]
    )
    return communication


def mark_manual_opened(communication):
    if communication.channel != Communication.Channel.WHATSAPP_MANUAL:
        raise ValidationError("Ação disponível somente para WhatsApp manual.")
    if not communication.metadata.get("manual_url"):
        raise ValidationError("O link manual ainda não foi preparado pelo worker.")
    communication.metadata = {
        **communication.metadata,
        "manual_opened_at": timezone.now().isoformat(),
    }
    communication.save(update_fields=["metadata", "updated_at"])
    return communication


def mark_manually_sent(communication):
    if communication.channel != Communication.Channel.WHATSAPP_MANUAL:
        raise ValidationError("Ação disponível somente para WhatsApp manual.")
    if "manual_opened_at" not in communication.metadata:
        raise ValidationError("Abra o WhatsApp antes de confirmar o envio manual.")
    now = timezone.now()
    communication.status = Communication.Status.SENT
    communication.sent_at = now
    communication.metadata = {
        **communication.metadata,
        "manual_confirmed_at": now.isoformat(),
    }
    communication.save(
        update_fields=["status", "sent_at", "metadata", "updated_at"]
    )
    communication.recipients.update(status=CommunicationRecipient.Status.SENT)
    return communication


def ensure_default_channels(owner, *, organization=None) -> None:
    organization = _resolve_organization(owner=owner, organization=organization)
    defaults = {
        Communication.Channel.IN_APP: (
            True,
            CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
            "in_app",
        ),
        Communication.Channel.EMAIL: (
            True,
            CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
            "django_email",
        ),
        Communication.Channel.WHATSAPP_MANUAL: (
            True,
            CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
            "whatsapp_manual",
        ),
        Communication.Channel.WHATSAPP: (
            False,
            CommunicationChannelConfig.ConnectionStatus.NOT_CONFIGURED,
            "",
        ),
        Communication.Channel.SMS: (
            False,
            CommunicationChannelConfig.ConnectionStatus.NOT_CONFIGURED,
            "",
        ),
    }
    for channel, (active, status, provider) in defaults.items():
        CommunicationChannelConfig.objects.get_or_create(
            organization=organization,
            channel=channel,
            defaults={
                "owner": owner,
                "is_active": active,
                "connection_status": status,
                "provider": provider,
            },
        )
