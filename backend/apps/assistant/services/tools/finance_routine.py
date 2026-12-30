"""Rotina do financeiro: sessões realizadas sem cobrança e pagamentos recebidos."""

from __future__ import annotations

from collections import OrderedDict
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone

from ..context import _money
from .base import MAX_ROWS, ToolContext, ToolError, _propose
from .parsing import _amount, _aware, _date, _range, _when, fold
from .scope import _patient, _transactions

UNBILLED_DAYS = 90
MAX_CHARGES = 50
PAYMENT_METHODS = {
    "pix": "pix",
    "dinheiro": "cash",
    "cartao_credito": "credit_card",
    "cartao_debito": "debit_card",
    "transferencia": "bank_transfer",
    "boleto": "boleto",
    "outro": "other",
}


def unbilled_sessions(ctx: ToolContext):
    """Sessões realizadas sem lançamento, no recorte do financeiro da pessoa.

    As de pacote ficam fora: o pacote já tem a cobrança dele.
    """

    from apps.finances.integrations.scheduling import unbilled_appointments_for
    from apps.scheduling.models import Appointment

    return unbilled_appointments_for(
        actor=ctx.user, organization=ctx.organization, membership=ctx.membership
    ).filter(status=Appointment.Status.COMPLETED, package__isnull=True)


def recent_unbilled(ctx: ToolContext, now: datetime):
    return unbilled_sessions(ctx).filter(start_time__gte=now - timedelta(days=UNBILLED_DAYS))


def _selected(ctx: ToolContext, args: dict):
    queryset = unbilled_sessions(ctx)
    start, end = _range(args, back=UNBILLED_DAYS, ahead=0)
    queryset = queryset.filter(start_time__gte=_aware(start), start_time__lt=_aware(end + timedelta(days=1)))
    if args.get("paciente"):
        queryset = queryset.filter(patient=_patient(ctx, args["paciente"]))
    return queryset.order_by("start_time")


def sessoes_sem_cobranca(ctx: ToolContext, args: dict) -> str:
    queryset = _selected(ctx, args)
    total = queryset.count()
    if not total:
        return "Nenhuma sessão realizada sem cobrança no período."
    rows = [
        f"- id {item.pk} · {_when(item.start_time)} · {ctx.tokens.token(item.patient_id)} · "
        f"{_money(item.session_value) if item.session_value else 'sem valor definido'}"
        for item in queryset[:MAX_ROWS]
    ]
    value = queryset.aggregate(total=Sum("session_value"))["total"] or Decimal("0")
    more = f"\n- … e mais {total - len(rows)}." if total > len(rows) else ""
    return f"Sessões realizadas sem cobrança: {total}, somando {_money(value)}\n" + "\n".join(rows) + more


def _session_ids(value) -> list[int]:
    try:
        return list(OrderedDict.fromkeys(int(str(item).lstrip("#")) for item in value))
    except (TypeError, ValueError) as exc:
        raise ToolError("Informe os números das sessões (campo id de sessoes_sem_cobranca).") from exc


def propor_cobrancas_sessoes(ctx: ToolContext, args: dict) -> str:
    wanted = args.get("sessoes")
    if isinstance(wanted, list) and wanted:
        ids = _session_ids(wanted)
        sessions = list(unbilled_sessions(ctx).filter(pk__in=ids).order_by("start_time"))
        if len(sessions) != len(ids):
            raise ToolError("Uma das sessões já tem cobrança, não foi realizada ou não é sua. Use sessoes_sem_cobranca.")
    else:
        sessions = list(_selected(ctx, args)[: MAX_CHARGES + 1])
    if len(sessions) > MAX_CHARGES:
        raise ToolError(f"São mais de {MAX_CHARGES} sessões. Escolha um paciente ou um período menor.")

    # A rota recusa o lote inteiro se uma sessão não tiver valor.
    billable = [item for item in sessions if item.session_value and item.session_value > 0]
    without_value = len(sessions) - len(billable)
    if not billable:
        raise ToolError(
            "Essas sessões não têm valor definido. O terapeuta precisa informar o valor na sessão."
            if without_value
            else "Não há sessão realizada sem cobrança."
        )
    today = timezone.localdate()
    due = _date(args.get("vencimento"), "o vencimento", default=today)
    if due < today:
        raise ToolError("O vencimento não pode estar no passado.")

    per_patient: OrderedDict[int, list] = OrderedDict()
    for item in billable:
        per_patient.setdefault(item.patient_id, []).append(item.session_value)
    summary = [
        f"{ctx.tokens.token(patient_id)}: {len(values)} {'sessão' if len(values) == 1 else 'sessões'}, {_money(sum(values))}"
        for patient_id, values in per_patient.items()
    ]
    summary.append(f"Total: {_money(sum(item.session_value for item in billable))}, vencimento {due:%d/%m/%Y}")
    if without_value:
        word = "sessão ficou" if without_value == 1 else "sessões ficaram"
        summary.append(f"Atenção: {without_value} {word} de fora por não ter valor definido.")
    count = len(billable)
    return _propose(
        ctx,
        kind="cobrar_sessoes",
        title=f"Gerar {count} {'cobrança' if count == 1 else 'cobranças'}",
        summary=summary,
        payload={"appointment_ids": [item.pk for item in billable], "due_date": due.isoformat(), "value_source": "session"},
    )


def propor_pagamento(ctx: ToolContext, args: dict) -> str:
    from apps.finances.models import FinancialTransaction

    try:
        pk = int(str(args.get("cobranca_id") or "").strip().lstrip("#"))
    except ValueError as exc:
        raise ToolError("Informe o número da cobrança (campo id de listar_cobrancas).") from exc
    charge = (
        _transactions(ctx).filter(pk=pk, transaction_type=FinancialTransaction.TransactionType.INCOME).first()
    )
    if charge is None:
        raise ToolError(f"Cobrança {pk} não encontrada no seu financeiro.")
    if not charge.can_pay():
        raise ToolError("Essa cobrança já foi paga ou cancelada.")
    method = PAYMENT_METHODS.get(fold(str(args.get("forma") or "")).strip().replace(" ", "_"))
    if method is None:
        raise ToolError("Pergunte como a pessoa pagou: pix, dinheiro, cartão, transferência, boleto ou outro.")
    outstanding = charge.outstanding_amount
    amount = _amount(args["valor"]) if args.get("valor") else outstanding
    if amount > outstanding:
        raise ToolError(f"O valor é maior que o que falta pagar ({_money(outstanding)}).")
    today = timezone.localdate()
    paid_on = _date(args.get("data"), "a data do pagamento", default=today)
    if paid_on > today:
        raise ToolError("A data do pagamento não pode estar no futuro.")

    payload = {"payment_method": method, "amount": f"{amount:.2f}"}
    if paid_on < today:
        payload["paid_at"] = _aware(paid_on, time(12, 0)).isoformat()
    summary = [
        f"De: {ctx.tokens.token(charge.patient_id)}" if charge.patient_id else "Cobrança sem paciente",
        f"Valor recebido: {_money(amount)}",
        f"Forma: {FinancialTransaction.PaymentMethod(method).label}",
        f"Data: {paid_on:%d/%m/%Y}",
    ]
    if charge.due_date:
        summary.insert(1, f"Cobrança: vencimento {charge.due_date:%d/%m/%Y}, falta {_money(outstanding)}")
    if amount < outstanding:
        summary.append(f"Atenção: pagamento parcial, continua faltando {_money(outstanding - amount)}.")
    return _propose(ctx, kind="receber", title="Registrar pagamento", summary=summary, payload=payload, target=charge.pk)
