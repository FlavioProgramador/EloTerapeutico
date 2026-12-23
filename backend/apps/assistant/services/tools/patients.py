"""Ferramentas de pacientes: busca, histórico administrativo e quem não voltou."""

from __future__ import annotations

from collections import Counter
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from ..context import _money
from .base import MAX_ROWS, ToolContext, ToolError
from .parsing import _when, fold
from .scope import _appointments, _patient, _patients, _transactions


def buscar_paciente(ctx: ToolContext, args: dict) -> str:
    from apps.patients.models import Patient

    needle = fold(str(args.get("nome") or "").strip())
    if len(needle) < 2:
        raise ToolError("Informe pelo menos duas letras do nome.")
    rows = []
    now = timezone.now()
    for patient in _patients(ctx).order_by("full_name")[:2000]:
        if needle not in fold(patient.full_name) and needle not in fold(patient.social_name or ""):
            continue
        appointments = _appointments(ctx).filter(patient=patient)
        upcoming = appointments.filter(start_time__gte=now).exclude(status="cancelled").order_by("start_time").first()
        last = appointments.filter(start_time__lt=now).order_by("-start_time").first()
        status = "ativo" if patient.status == Patient.Status.ACTIVE else patient.get_status_display().lower()
        rows.append(
            f"- {ctx.tokens.token(patient.pk)} · {status}"
            + (f" · próxima sessão {_when(upcoming.start_time)} (id {upcoming.pk})" if upcoming else " · sem sessão marcada")
            + (f" · última {timezone.localtime(last.start_time):%d/%m/%Y}" if last else "")
        )
        if len(rows) >= 8:
            break
    if not rows:
        return "Nenhum paciente com esse nome."
    return "Pacientes encontrados (o terapeuta vê os nomes no lugar dos marcadores):\n" + "\n".join(rows)


def historico_paciente(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    token = ctx.tokens.token(patient.pk)
    lines = [f"Histórico administrativo de {token} (sem dados clínicos):"]
    if ctx.can("scheduling.view"):
        year_ago = timezone.now() - timedelta(days=365)
        sessions = _appointments(ctx).filter(patient=patient)
        counts = Counter(sessions.filter(start_time__gte=year_ago).values_list("status", flat=True))
        from apps.scheduling.models import Appointment

        labels = dict(Appointment.Status.choices)
        lines.append(
            "- Sessões nos últimos 12 meses: "
            + (", ".join(f"{str(labels.get(k, k)).lower()}: {v}" for k, v in counts.most_common()) or "nenhuma")
        )
        now = timezone.now()
        last = sessions.filter(start_time__lt=now, status="completed").order_by("-start_time").first()
        upcoming = sessions.filter(start_time__gte=now).exclude(status="cancelled").order_by("start_time").first()
        lines.append(f"- Última sessão realizada: {_when(last.start_time) if last else 'nenhuma'}")
        lines.append(
            f"- Próxima sessão: {_when(upcoming.start_time) + f' (id {upcoming.pk})' if upcoming else 'nenhuma marcada'}"
        )
    if ctx.can("finances.view"):
        from apps.finances.models import FinancialTransaction

        open_rows = _transactions(ctx).filter(
            patient=patient,
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            payment_status__in=[FinancialTransaction.PaymentStatus.PENDING, FinancialTransaction.PaymentStatus.PARTIAL],
        )
        total = sum(((row.amount or 0) - (row.paid_amount or 0) for row in open_rows), Decimal("0"))
        late = open_rows.filter(due_date__lt=timezone.localdate()).count()
        lines.append(f"- Em aberto: {_money(total)} em {open_rows.count()} cobrança(s), {late} vencida(s)")
    if patient.session_value:
        lines.append(f"- Valor da sessão no cadastro: {_money(patient.session_value)}")
    if ctx.can("forms.view"):
        from apps.forms.models import FormSubmission
        from apps.forms.selectors.submissions import submissions_for_user

        pending = submissions_for_user(user=ctx.user, organization=ctx.organization).filter(
            patient=patient, status=FormSubmission.Status.DRAFT
        )
        lines.append(f"- Formulários enviados sem resposta: {pending.count()}")
    return "\n".join(lines)


def pacientes_sem_retorno(ctx: ToolContext, args: dict) -> str:
    from apps.patients.models import Patient

    try:
        days = max(7, min(365, int(args.get("dias") or 30)))
    except (TypeError, ValueError):
        days = 30
    now = timezone.now()
    since = now - timedelta(days=days)
    appointments = _appointments(ctx)
    recent = set(appointments.filter(start_time__gte=since).values_list("patient_id", flat=True))
    rows = []
    for patient in _patients(ctx).filter(status=Patient.Status.ACTIVE).exclude(pk__in=recent).order_by("full_name")[:500]:
        last = appointments.filter(patient=patient, start_time__lt=now).order_by("-start_time").first()
        rows.append(
            f"- {ctx.tokens.token(patient.pk)} · última sessão "
            + (f"{timezone.localtime(last.start_time):%d/%m/%Y}" if last else "nunca")
        )
        if len(rows) >= MAX_ROWS:
            break
    if not rows:
        return f"Todos os pacientes ativos tiveram ou têm sessão nos últimos {days} dias."
    return f"Pacientes ativos sem sessão há mais de {days} dias e sem nada marcado: {len(rows)}\n" + "\n".join(rows)
