"""Ferramentas de comunicações: mensagem a um paciente e lembretes de pagamento."""

from __future__ import annotations

from decimal import Decimal

from django.utils import timezone

from ..context import _money
from .base import MAX_ROWS, ToolContext, ToolError, _propose
from .parsing import fold
from .scope import _appointment, _patient, _transactions

MESSAGE_CATEGORIES = {
    "lembrete": "appointment_reminder",
    "confirmacao": "appointment_confirmation",
    "remarcacao": "appointment_rescheduled",
    "cancelamento": "appointment_canceled",
    "formulario": "form_reminder",
    "pagamento": "payment_due",
    "outro": "other",
}


PAYMENT_CATEGORIES = {"payment_due", "payment_overdue"}


def _is_payment_message(action: dict) -> bool:
    return action["kind"] == "mensagem" and action["payload"].get("category") in PAYMENT_CATEGORIES


def propor_mensagem(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    text = str(args.get("texto") or "").strip()[:2000]
    if len(text) < 5:
        raise ToolError("Escreva o texto da mensagem.")
    channel = "email" if str(args.get("canal") or "").lower().startswith("e") else "whatsapp_manual"
    category = MESSAGE_CATEGORIES.get(fold(str(args.get("tipo") or "outro")), "other")
    if category in PAYMENT_CATEGORIES and any(_is_payment_message(action) for action in ctx.actions):
        raise ToolError(
            "Para lembrar mais de um paciente do pagamento, use propor_lembretes_pagamento uma única vez: "
            "ela prepara todos, com os valores certos."
        )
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


def _reminder_text(token: str, charges: list[tuple]) -> str:
    total = _money(sum((amount for _, amount in charges), Decimal("0")))
    dates = [f"{due:%d/%m}" for due, _ in charges]
    if len(charges) == 1:
        detail = f"consta em aberto o pagamento de {total}, com vencimento em {dates[0]}."
    else:
        listed = f"{', '.join(dates[:-1])} e {dates[-1]}"
        detail = f"constam em aberto {len(charges)} pagamentos, com vencimento em {listed}, no total de {total}."
    return (
        f"Olá, {token}! Tudo bem? Passando para lembrar que {detail} "
        "Se você já pagou, por favor desconsidere esta mensagem. Qualquer dúvida, estou à disposição."
    )


def propor_lembretes_pagamento(ctx: ToolContext, args: dict) -> str:
    """Um lembrete por paciente com cobrança vencida, montado pelo sistema.

    O texto e a soma não dependem do modelo: ele pulava pacientes e mandava uma
    mensagem por cobrança quando fazia isso um a um.
    """

    from apps.finances.models import FinancialTransaction

    if "financeiro" not in ctx.sources or not ctx.can("finances.view"):
        raise ToolError("Sem acesso ao financeiro para saber quem está em atraso.")
    status = FinancialTransaction.PaymentStatus
    rows = (
        _transactions(ctx)
        .filter(
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            payment_status__in=[status.PENDING, status.PARTIAL],
            due_date__lt=timezone.localdate(),
            patient__isnull=False,
        )
        .order_by("due_date", "pk")
        .values_list("patient_id", "due_date", "amount", "paid_amount")
    )
    by_patient: dict[int, list[tuple]] = {}
    for patient_id, due, amount, paid in rows:
        owed = (amount or Decimal("0")) - (paid or Decimal("0"))
        if owed > 0:
            by_patient.setdefault(patient_id, []).append((due, owed))
    if not by_patient:
        return "Nenhum paciente com pagamento vencido. Nenhum lembrete foi preparado."

    email = str(args.get("canal") or "").lower().startswith("e")
    chosen = list(by_patient.items())[:MAX_ROWS]
    # Substitui os avisos de pagamento já propostos nesta resposta, para ninguém receber dois.
    ctx.actions[:] = [action for action in ctx.actions if not _is_payment_message(action)]
    lines = []
    for patient_id, charges in chosen:
        token = ctx.tokens.token(patient_id)
        total = _money(sum((amount for _, amount in charges), Decimal("0")))
        overdue = f"Em atraso: {total} em {len(charges)} cobrança{'s' if len(charges) > 1 else ''}"
        _propose(
            ctx,
            kind="mensagem",
            title="Lembrete de pagamento",
            summary=[f"Para: {token}", overdue],
            payload={
                "patient_id": patient_id,
                "channel": "email" if email else "whatsapp_manual",
                "category": "payment_overdue",
                "subject": "Lembrete de pagamento",
                "body": _reminder_text(token, charges),
            },
        )
        lines.append(f"- {token} · {overdue}")
    left = len(by_patient) - len(chosen)
    more = f"\n- … e mais {left} sem lembrete preparado." if left else ""
    return (
        f"Lembretes preparados: {len(chosen)}, um cartão por paciente, com o texto pronto e um botão para enviar todos. "
        "Nada foi enviado. Liste os pacientes e os valores abaixo e não escreva o texto das mensagens na resposta.\n"
        + "\n".join(lines)
        + more
    )
