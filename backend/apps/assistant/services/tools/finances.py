"""Ferramentas do financeiro: resumo, cobranças e proposta de cobrança."""

from __future__ import annotations

from django.utils import timezone

from ..context import _money
from .base import MAX_ROWS, ToolContext, _propose
from .parsing import _amount, _date, _given, _range
from .scope import _patient, _transactions


def resumo_financeiro(ctx: ToolContext, args: dict) -> str:
    from apps.finances.selectors import financial_summary

    today = timezone.localdate()
    start, end = _range({"de": args.get("de") or today.replace(day=1), "ate": args.get("ate") or today}, ahead=0)
    summary = financial_summary(
        user=ctx.user, organization=ctx.organization, membership=ctx.membership, start_date=start, end_date=end
    )
    return (
        f"Financeiro de {start:%d/%m/%Y} a {end:%d/%m/%Y}: recebido {_money(summary['received'])} "
        f"({summary['received_count']} pagamentos); despesas pagas {_money(summary['paid_expenses'])}; "
        f"a receber {_money(summary['receivable'])}; a pagar {_money(summary['payable'])}; "
        f"vencido {_money(summary['overdue'])}."
    )


def listar_cobrancas(ctx: ToolContext, args: dict) -> str:
    from apps.finances.models import FinancialTransaction

    today = timezone.localdate()
    kind = str(args.get("situacao") or "abertas")
    queryset = _transactions(ctx).filter(transaction_type=FinancialTransaction.TransactionType.INCOME)
    open_states = [FinancialTransaction.PaymentStatus.PENDING, FinancialTransaction.PaymentStatus.PARTIAL]
    if kind == "vencidas":
        queryset = queryset.filter(payment_status__in=open_states, due_date__lt=today)
    elif kind == "pagas":
        start, end = _range(args, back=30, ahead=0)
        queryset = queryset.filter(payment_status=FinancialTransaction.PaymentStatus.PAID, paid_at__date__gte=start, paid_at__date__lte=end)
    else:
        queryset = queryset.filter(payment_status__in=open_states)
    if args.get("paciente"):
        queryset = queryset.filter(patient=_patient(ctx, args["paciente"]))
    total = queryset.count()
    rows = []
    for row in queryset.order_by("due_date")[:MAX_ROWS]:
        late = " (vencida)" if row.due_date and row.due_date < today and row.payment_status in open_states else ""
        due = f"vence {row.due_date:%d/%m/%Y}" if row.due_date else "sem vencimento"
        rows.append(
            f"- id {row.pk} · {ctx.tokens.token(row.patient_id)} · {_money((row.amount or 0) - (row.paid_amount or 0) if row.payment_status in open_states else row.amount)} · "
            f"{due}{late} · {row.get_payment_status_display()}"
        )
    if not rows:
        return f"Nenhuma cobrança ({kind})."
    more = f"\n- … e mais {total - len(rows)}." if total > len(rows) else ""
    return f"Cobranças ({kind}): {total}\n" + "\n".join(rows) + more


def propor_cobranca(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    amount = _amount(args["valor"] if _given(args.get("valor")) else patient.session_value)
    due = _date(args.get("vencimento"), "o vencimento", default=timezone.localdate())
    description = " ".join(str(args.get("descricao") or "").split())[:255] or "Sessão de psicoterapia"
    return _propose(
        ctx,
        kind="cobrar",
        title="Gerar cobrança",
        summary=[
            f"Paciente: {ctx.tokens.token(patient.pk)}",
            f"Valor: {_money(amount)}",
            f"Vencimento: {due:%d/%m/%Y}",
            f"Descrição: {description}",
        ],
        payload={
            "type": "income",
            "category": "session",
            "amount": float(amount),
            "status": "pending",
            "due_date": due.isoformat(),
            "description": description,
            "patient": patient.pk,
        },
    )
