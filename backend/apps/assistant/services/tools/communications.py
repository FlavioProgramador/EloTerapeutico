"""Ferramenta de comunicações: proposta de mensagem ao paciente."""

from __future__ import annotations

from .base import ToolContext, ToolError, _propose
from .parsing import fold
from .scope import _appointment, _patient

MESSAGE_CATEGORIES = {
    "lembrete": "appointment_reminder",
    "confirmacao": "appointment_confirmation",
    "remarcacao": "appointment_rescheduled",
    "cancelamento": "appointment_canceled",
    "formulario": "form_reminder",
    "pagamento": "payment_due",
    "outro": "other",
}


def propor_mensagem(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    text = str(args.get("texto") or "").strip()[:2000]
    if len(text) < 5:
        raise ToolError("Escreva o texto da mensagem.")
    channel = "email" if str(args.get("canal") or "").lower().startswith("e") else "whatsapp_manual"
    category = MESSAGE_CATEGORIES.get(fold(str(args.get("tipo") or "outro")), "other")
    payload = {
        "patient_id": patient.pk,
        "channel": channel,
        "category": category,
        "body": text,
    }
    if channel == "email":
        payload["subject"] = " ".join(str(args.get("assunto") or "Mensagem do consultório").split())[:120]
    if args.get("sessao_id"):
        appointment = _appointment(ctx, args.get("sessao_id"))
        if appointment.patient_id == patient.pk:
            payload["appointment_id"] = appointment.pk
    return _propose(
        ctx,
        kind="mensagem",
        title="Enviar mensagem" if channel == "email" else "Mensagem por WhatsApp",
        summary=[
            f"Para: {ctx.tokens.token(patient.pk)}",
            f"Canal: {'E-mail' if channel == 'email' else 'WhatsApp (você envia pelo seu celular)'}",
        ],
        payload=payload,
    )
