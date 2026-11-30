"""WhatsApp da clínica: liga e desliga as automações que já existem no módulo.

Não há um segundo motor de envio: cada interruptor é uma ``CommunicationAutomation``
com modelo próprio da organização. Nada é ligado sem ação de alguém.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Any

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.core.public_errors import PublicPermissionDenied
from apps.organizations.services.audit import audit_organization_action

from ..models import (
    Communication,
    CommunicationAutomation,
    CommunicationAutomationRun,
    CommunicationChannelConfig,
    CommunicationTemplate,
    WhatsAppSettings,
)
from ..validators import validate_template_text
from .billing import get_plan_communication_entitlement
from .privacy import normalize_phone

logger = logging.getLogger(__name__)
PLACEHOLDER = re.compile(r"{{\s*([a-z_]+)\s*}}")
META_NAME = re.compile(r"[a-z0-9_]{1,512}")
OTP_KEY = "otp"
CANCEL_NOTICE_EVENT = "whatsapp.cancel_notice"
BIRTHDAY_EVENT = "patient.birthday"
CLINIC_ALERT_EVENT = "whatsapp.clinic_alert"
HOURS = CommunicationAutomation.DelayUnit.HOURS
DAYS = CommunicationAutomation.DelayUnit.DAYS
MINUTES = CommunicationAutomation.DelayUnit.MINUTES


@dataclass(frozen=True)
class MessageType:
    key: str
    name: str
    category: str
    event: str
    body: str
    delay: int = 0
    unit: str = MINUTES
    before: bool = False
    leads: tuple[int, ...] = ()

    @property
    def slug(self) -> str:
        return f"whatsapp-{self.key}"


CATEGORY = Communication.Category
MESSAGES: dict[str, MessageType] = {
    item.key: item
    for item in (
        MessageType(
            "reminder",
            "WhatsApp: lembrete de consulta",
            CATEGORY.APPOINTMENT_REMINDER,
            "appointment.reminder_due",
            "Olá, {{patient_name}}! Você tem uma sessão com {{therapist_name}} em {{appointment_date}}, "
            "às {{appointment_time}}.\n\nConfirme sua presença: {{confirmation_link}}",
            24,
            HOURS,
            True,
            (3, 6, 12, 24, 48, 72),
        ),
        MessageType(
            "reminder_2h",
            "WhatsApp: lembrete 2 horas antes",
            CATEGORY.APPOINTMENT_REMINDER,
            "appointment.reminder_due",
            "Olá, {{patient_name}}! Sua sessão com {{therapist_name}} é hoje, às {{appointment_time}}.",
            2,
            HOURS,
            True,
        ),
        MessageType(
            "birthday",
            "WhatsApp: aniversário",
            CATEGORY.PATIENT_MESSAGE,
            BIRTHDAY_EVENT,
            "Olá, {{patient_name}}! Feliz aniversário! Um abraço da equipe {{clinic_name}}.",
        ),
        MessageType(
            "payment",
            "WhatsApp: lembrete de cobrança",
            CATEGORY.PAYMENT_DUE,
            "financial.payment_due_soon",
            "Olá, {{payer_name}}! Há um pagamento de {{payment_amount}} com vencimento em {{payment_due_date}}. "
            "Se já pagou, desconsidere. {{clinic_name}}",
            3,
            DAYS,
            True,
            (1, 2, 3, 5, 7),
        ),
        MessageType(
            "cancel",
            "WhatsApp: aviso de cancelamento",
            CATEGORY.APPOINTMENT_CANCELED,
            CANCEL_NOTICE_EVENT,
            "Olá, {{patient_name}}. A sessão de {{appointment_date}}, às {{appointment_time}}, com "
            "{{therapist_name}} foi cancelada. Fale com a gente para remarcar. {{clinic_name}}",
        ),
        MessageType(
            "clinic_alert",
            "WhatsApp: aviso de ausência para a clínica",
            CATEGORY.SYSTEM_NOTIFICATION,
            CLINIC_ALERT_EVENT,
            "Um paciente avisou que não vai à sessão de {{appointment_date}}, às {{appointment_time}}, "
            "com {{therapist_name}}. Veja na agenda.",
        ),
    )
}


# --- Leituras ---------------------------------------------------------------------


def whatsapp_settings(organization) -> WhatsAppSettings:
    """As salvas ou os padrões em memória (não grava nada)."""

    return WhatsAppSettings.objects.filter(organization=organization).first() or WhatsAppSettings(
        organization=organization
    )


def api_channel(organization) -> CommunicationChannelConfig | None:
    """O número conectado, só quando está pronto para enviar."""

    return CommunicationChannelConfig.objects.filter(
        organization=organization,
        channel=Communication.Channel.WHATSAPP,
        is_active=True,
        connection_status=CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
    ).first()


def _template(organization, message: MessageType) -> CommunicationTemplate | None:
    return CommunicationTemplate.objects.filter(
        organization=organization, slug=message.slug, channel=Communication.Channel.WHATSAPP
    ).first()


def _automation(organization, message: MessageType) -> CommunicationAutomation | None:
    return (
        CommunicationAutomation.objects.filter(
            organization=organization, template__slug=message.slug, template__organization=organization
        )
        .select_related("template")
        .order_by("pk")
        .first()
    )


def placeholders(body: str) -> list[str]:
    """Variáveis na ordem em que aparecem, sem repetir: {{1}}, {{2}}... do modelo da Meta."""

    return list(dict.fromkeys(PLACEHOLDER.findall(body)))


def meta_text(body: str) -> str:
    order = {name: index for index, name in enumerate(placeholders(body), start=1)}
    return PLACEHOLDER.sub(lambda match: f"{{{{{order[match.group(1)]}}}}}", body)


def is_enabled(organization, message: MessageType, settings: WhatsAppSettings) -> bool:
    if message.key == "clinic_alert":
        return settings.clinic_alert
    automation = _automation(organization, message)
    if message.key == "cancel":
        return bool(settings.offer_cancel_notice and automation and automation.is_active)
    return bool(automation and automation.is_active)


def overview(*, organization, user) -> dict[str, Any]:
    settings = whatsapp_settings(organization)
    channel = api_channel(organization)
    entitlement = get_plan_communication_entitlement(user)
    messages = []
    for message in MESSAGES.values():
        template = _template(organization, message)
        automation = _automation(organization, message)
        body = template.body_template if template else message.body
        messages.append(
            {
                "key": message.key,
                "enabled": is_enabled(organization, message, settings),
                "body": body,
                "default_body": message.body,
                "meta_text": meta_text(body),
                "meta_name": settings.meta_templates.get(message.key, ""),
                "lead": automation.delay_value if automation and message.leads else message.delay,
                "leads": message.leads,
                # Também sai por e-mail: a tela avisa, para ninguém mandar em dobro sem saber.
                "email_active": CommunicationAutomation.objects.filter(
                    organization=organization,
                    event_type=message.event,
                    channel=Communication.Channel.EMAIL,
                    is_active=True,
                ).exists(),
            }
        )
    return {
        "mode": settings.mode,
        "api_ready": channel is not None,
        "api_number": channel.public_identifier if channel else "",
        "plan_allows_api": entitlement is None or entitlement.whatsapp_enabled,
        "clinic_phone": settings.clinic_phone,
        "otp_meta_name": settings.meta_templates.get(OTP_KEY, ""),
        "messages": messages,
    }


# --- Escrita ----------------------------------------------------------------------


def _ensure_plan(user) -> None:
    entitlement = get_plan_communication_entitlement(user)
    if entitlement is not None and not entitlement.automations_enabled:
        raise PublicPermissionDenied("Seu plano atual não inclui automações de comunicação.")


def _withdraw_pending(automation: CommunicationAutomation) -> None:
    """Tira da fila o que ainda não saiu e libera a rotina para agendar de novo com a regra atual."""

    pending = Communication.objects.filter(
        automation_runs__automation=automation,
        status__in=[Communication.Status.SCHEDULED, Communication.Status.QUEUED],
    )
    ids = list(pending.values_list("pk", flat=True))
    now = timezone.now()
    for communication in Communication.objects.select_for_update().filter(pk__in=ids):
        if communication.status not in {Communication.Status.SCHEDULED, Communication.Status.QUEUED}:
            continue
        communication.status = Communication.Status.CANCELED
        communication.canceled_at = now
        # A chave volta a ficar livre: senão a mensagem refeita seria tomada pela cancelada.
        communication.idempotency_key = f"withdrawn:{communication.pk}:{communication.idempotency_key}"[:160]
        communication.save(update_fields=["status", "canceled_at", "idempotency_key", "updated_at"])
        CommunicationAutomationRun.objects.filter(automation=automation, communication=communication).delete()


def _ensure_template(*, organization, actor, message: MessageType) -> CommunicationTemplate:
    template = _template(organization, message)
    if template is None:
        template = CommunicationTemplate(
            organization=organization,
            owner=actor,
            created_by=actor,
            name=message.name,
            slug=message.slug,
            category=message.category,
            channel=Communication.Channel.WHATSAPP,
            body_template=message.body,
            description="Texto usado pela tela WhatsApp, em Configurações.",
        )
        template.allowed_variables = validate_template_text("", message.body)
        template.save()
    return template


def _ensure_automation(*, organization, actor, message: MessageType, mode: str) -> CommunicationAutomation:
    automation = _automation(organization, message)
    if automation is None:
        automation = CommunicationAutomation.objects.create(
            organization=organization,
            owner=actor,
            created_by=actor,
            name=message.name,
            description="Ligada e desligada em Configurações, WhatsApp.",
            event_type=message.event,
            channel=mode,
            template=_ensure_template(organization=organization, actor=actor, message=message),
            is_active=False,
            delay_value=message.delay,
            delay_unit=message.unit,
            send_before_event=message.before,
        )
    return automation


def _clean_body(message: MessageType, body: str) -> str:
    body = body.strip()
    if not body:
        raise ValidationError({"body": "Escreva o texto da mensagem."})
    if len(body) > 1000:
        raise ValidationError({"body": "Use até 1000 caracteres."})
    allowed = set(allowed_variables(message))
    unknown = sorted(set(PLACEHOLDER.findall(body)) - allowed)
    if unknown:
        raise ValidationError({"body": "Variável não disponível aqui: " + ", ".join(f"{{{{{item}}}}}" for item in unknown)})
    try:
        validate_template_text("", body)
    except Exception as exc:
        raise ValidationError({"body": "O texto tem uma variável inválida."}) from exc
    return body


def allowed_variables(message: MessageType) -> tuple[str, ...]:
    people = ("patient_name", "therapist_name", "clinic_name")
    if message.key in {"reminder", "reminder_2h"}:
        return (
            *people,
            "appointment_date",
            "appointment_time",
            "appointment_location",
            "confirmation_link",
            "cancellation_link",
            "reschedule_link",
        )
    if message.key == "cancel":
        return (*people, "appointment_date", "appointment_time", "appointment_location")
    if message.key == "clinic_alert":
        return ("therapist_name", "clinic_name", "appointment_date", "appointment_time")
    if message.key == "payment":
        return ("payer_name", *people, "payment_amount", "payment_due_date")
    return people


def _clean_meta_name(value: str) -> str:
    value = value.strip()
    if value and not META_NAME.fullmatch(value):
        raise ValidationError({"meta_name": "Use o nome como aparece na Meta: letras minúsculas, números e _."})
    return value


@transaction.atomic
def update_whatsapp(*, organization, actor, data: dict[str, Any], request=None) -> WhatsAppSettings:
    """Aplica só o que veio em ``data``: ``mode``, ``clinic_phone``, ``otp_meta_name`` e ``message``."""

    _ensure_plan(actor)
    settings, _ = WhatsAppSettings.objects.select_for_update().get_or_create(organization=organization)
    if "mode" in data and data["mode"] != settings.mode:
        _change_mode(organization=organization, actor=actor, settings=settings, mode=data["mode"])
    if "clinic_phone" in data:
        settings.clinic_phone = normalize_phone(data["clinic_phone"])
        if not settings.clinic_phone:
            settings.clinic_alert = False
    if "otp_meta_name" in data:
        _set_meta_name(settings, OTP_KEY, data["otp_meta_name"])
    if "message" in data:
        _update_message(organization=organization, actor=actor, settings=settings, data=data["message"])
    settings.save()
    # Sem textos, telefone ou nomes: só quais partes mudaram.
    changed = ",".join(sorted([key for key in data if key != "message"] + list(data.get("message", {}))))
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=organization,
        request=request,
        metadata={"operation": "whatsapp_settings_updated", "changed_fields": changed},
    )
    return settings


def _set_meta_name(settings: WhatsAppSettings, key: str, value: str) -> None:
    name = _clean_meta_name(value)
    names = dict(settings.meta_templates or {})
    if name:
        names[key] = name
    else:
        names.pop(key, None)
    settings.meta_templates = names


def _change_mode(*, organization, actor, settings: WhatsAppSettings, mode: str) -> None:
    if mode == WhatsAppSettings.Mode.API:
        entitlement = get_plan_communication_entitlement(actor)
        if entitlement is not None and not entitlement.whatsapp_enabled:
            raise PublicPermissionDenied("Seu plano atual não inclui WhatsApp Business.")
        if api_channel(organization) is None:
            raise ValidationError({"mode": "Conecte e ative o número em Comunicações, Canais, antes de usar a API."})
    else:
        # O aviso à clínica depende de envio automático.
        settings.clinic_alert = False
    settings.mode = mode
    for message in MESSAGES.values():
        automation = _automation(organization, message)
        if automation is not None and automation.channel != mode:
            _withdraw_pending(automation)
            automation.channel = mode
            automation.save(update_fields=["channel", "updated_at"])


def _update_message(*, organization, actor, settings: WhatsAppSettings, data: dict[str, Any]) -> None:
    message = MESSAGES[data["key"]]
    if "meta_name" in data:
        _set_meta_name(settings, message.key, data["meta_name"])
    reschedule = False
    if "body" in data:
        body = _clean_body(message, data["body"])
        template = _ensure_template(organization=organization, actor=actor, message=message)
        if template.body_template != body:
            template.body_template = body
            template.allowed_variables = validate_template_text("", body)
            template.updated_by = actor
            template.save()
            reschedule = True
    if message.key == "clinic_alert":
        if "enabled" in data:
            _toggle_clinic_alert(organization=organization, actor=actor, settings=settings, enabled=data["enabled"])
        return
    automation = _automation(organization, message)
    if automation is None and not ({"enabled", "lead"} & set(data)):
        return
    automation = _ensure_automation(organization=organization, actor=actor, message=message, mode=settings.mode)
    if "lead" in data:
        if data["lead"] not in message.leads:
            raise ValidationError({"lead": "Antecedência inválida."})
        reschedule = reschedule or automation.delay_value != data["lead"]
        automation.delay_value = data["lead"]
    if "enabled" in data:
        reschedule = reschedule or (automation.is_active and not data["enabled"])
        automation.is_active = data["enabled"]
        if message.key == "cancel":
            settings.offer_cancel_notice = data["enabled"]
    if reschedule:
        _withdraw_pending(automation)
    automation.channel = settings.mode
    automation.updated_by = actor
    automation.save()


def _toggle_clinic_alert(*, organization, actor, settings: WhatsAppSettings, enabled: bool) -> None:
    if enabled:
        if settings.mode != WhatsAppSettings.Mode.API:
            raise ValidationError({"enabled": "Este aviso precisa de um número conectado à API."})
        if not settings.clinic_phone:
            raise ValidationError({"clinic_phone": "Informe o telefone da clínica que recebe o aviso."})
        _ensure_template(organization=organization, actor=actor, message=MESSAGES["clinic_alert"])
    settings.clinic_alert = enabled


# --- Envios específicos -----------------------------------------------------------


def can_notify_cancel(organization) -> bool:
    return is_enabled(organization, MESSAGES["cancel"], whatsapp_settings(organization))


def notify_cancellation(appointment) -> bool:
    """Aviso pedido por quem cancelou, uma sessão por vez. Cancelamentos em lote não passam aqui."""

    from .automations import emit_domain_event

    if not can_notify_cancel(appointment.organization):
        return False
    created = emit_domain_event(
        owner=appointment.therapist,
        event_type=CANCEL_NOTICE_EVENT,
        organization=appointment.organization,
        patient=appointment.patient,
        appointment=appointment,
        source_object_type="agenda.Appointment",
        source_object_id=str(appointment.pk),
        event_version=appointment.updated_at.isoformat(),
    )
    return bool(created)


def alert_clinic_of_absence(appointment) -> bool:
    """"Não vou" do paciente, para o telefone da clínica. Sem nome nem recado na mensagem."""

    from .creation import create_communication

    settings = whatsapp_settings(appointment.organization)
    template = _template(appointment.organization, MESSAGES["clinic_alert"])
    if not settings.clinic_alert or not settings.clinic_phone or template is None:
        return False
    try:
        with transaction.atomic():
            create_communication(
                owner=appointment.therapist,
                created_by=None,
                organization=appointment.organization,
                channel=Communication.Channel.WHATSAPP,
                category=Communication.Category.SYSTEM_NOTIFICATION,
                appointment=appointment,
                template=template,
                idempotency_key=f"clinic-alert:{appointment.pk}:{appointment.patient_response_at.isoformat()}",
                source_event=CLINIC_ALERT_EVENT,
                source_object_type="agenda.Appointment",
                source_object_id=str(appointment.pk),
                controlled_destination=settings.clinic_phone,
            )
    except Exception as exc:  # limite do plano, canal desligado: o sino já avisou a equipe
        logger.info("clinic_alert_skipped", extra={"reason": exc.__class__.__name__})
        return False
    return True


def meta_message(communication) -> tuple[str, list[str]] | None:
    """Nome do modelo aprovado e os valores, na ordem do texto. Nulo: envia texto livre."""

    slug = communication.template.slug if communication.template_id else ""
    if not slug.startswith("whatsapp-"):
        return None
    name = whatsapp_settings(communication.organization).meta_templates.get(slug.removeprefix("whatsapp-"))
    if not name:
        return None
    body = str((communication.template_snapshot or {}).get("body_template", ""))
    values = communication.variables_snapshot or {}
    # A Meta recusa parâmetro vazio, com quebra de linha ou com espaços seguidos.
    return name, [" ".join(str(values.get(key) or "-").split()) or "-" for key in placeholders(body)]


# --- Código de verificação --------------------------------------------------------


def otp_ready(organization) -> bool:
    return bool(whatsapp_settings(organization).meta_templates.get(OTP_KEY)) and api_channel(organization) is not None


def send_verification_code(*, organization, phone: str, code: str) -> None:
    """Envia o código na hora. Ele nunca é gravado em claro nem registrado em log."""

    from ..providers import get_provider

    channel = api_channel(organization)
    name = whatsapp_settings(organization).meta_templates.get(OTP_KEY)
    if channel is None or not name:
        raise ValidationError("A verificação por WhatsApp não está disponível agora.")
    provider: Any = get_provider(Communication.Channel.WHATSAPP, config=channel)
    if not hasattr(provider, "send_code"):
        raise ValidationError("A verificação por WhatsApp não está disponível agora.")
    try:
        provider.send_code(normalize_phone(phone), template=name, code=code)
    except Exception as exc:
        logger.warning("booking_code_failed", extra={"reason": exc.__class__.__name__})
        raise ValidationError("Não foi possível enviar o código agora. Tente de novo em instantes.") from exc
