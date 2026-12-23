"""Ferramentas da agenda: consultas e propostas de marcar, remarcar e desmarcar."""

from __future__ import annotations

from collections import Counter
from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.utils import timezone

from apps.organizations.permissions import is_limited

from ..context import _money, available_sources
from .base import MAX_ROWS, ToolContext, ToolError, _propose
from .parsing import _aware, _date, _range, _time, _when
from .scope import _appointment, _appointments, _patient


def listar_sessoes(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    start, end = _range(args, back=0, ahead=7)
    queryset = _appointments(ctx).filter(start_time__gte=_aware(start), start_time__lt=_aware(end + timedelta(days=1)))
    if args.get("paciente"):
        queryset = queryset.filter(patient=_patient(ctx, args["paciente"]))
    status = str(args.get("situacao") or "").strip()
    if status:
        if status not in dict(Appointment.Status.choices):
            raise ToolError("Situação inválida.")
        queryset = queryset.filter(status=status)
    total = queryset.count()
    rows = [
        f"- id {item.pk} · {_when(item.start_time)}-{timezone.localtime(item.end_time):%H:%M} · "
        f"{ctx.tokens.token(item.patient_id)} · {item.get_status_display()} · {item.get_modality_display()}"
        for item in queryset.order_by("start_time")[:MAX_ROWS]
    ]
    header = f"Sessões de {start:%d/%m/%Y} a {end:%d/%m/%Y}: {total}"
    if not rows:
        return header + ". Nenhuma."
    more = f"\n- … e mais {total - len(rows)}." if total > len(rows) else ""
    return header + "\n" + "\n".join(rows) + more


def comparecimento(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    start, end = _range(args, back=90, ahead=0)
    queryset = _appointments(ctx).filter(start_time__gte=_aware(start), start_time__lt=_aware(end + timedelta(days=1)))
    if args.get("paciente"):
        queryset = queryset.filter(patient=_patient(ctx, args["paciente"]))
    counts = Counter(queryset.values_list("status", flat=True))
    labels = dict(Appointment.Status.choices)
    done = counts.get("completed", 0)
    missed = counts.get("missed", 0)
    rate = round(done * 100 / (done + missed)) if done + missed else None
    by_status = ", ".join(f"{str(labels.get(k, k)).lower()}: {v}" for k, v in counts.most_common()) or "nenhuma sessão"
    text = f"De {start:%d/%m/%Y} a {end:%d/%m/%Y}: {by_status}."
    if rate is not None:
        text += f" Comparecimento (realizadas sobre realizadas + faltas): {rate}%."
    return text


def resumo_semanal(ctx: ToolContext, args: dict) -> str:
    from ..weekly import build_weekly_summary, weekly_text

    # O financeiro só entra se a pessoa deixou a Lia consultá-lo nesta conversa.
    allowed = {item["key"] for item in available_sources(ctx.membership)} & ctx.sources
    sections = {"sessions", "current", "patients", "forms"}
    if "financeiro" in allowed:
        sections.add("finances")
    if "pacientes" not in allowed:
        sections.discard("patients")
    if "formularios" not in allowed:
        sections.discard("forms")
    data = build_weekly_summary(
        user=ctx.user, organization=ctx.organization, membership=ctx.membership, sections=sections
    )
    return weekly_text(data)


def propor_agendamento(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    patient = _patient(ctx, args.get("paciente"))
    day = _date(args.get("data"), "a data")
    moment = _time(args.get("hora"))
    start = _aware(day, moment)
    if start < timezone.now():
        raise ToolError("Esse horário já passou. Confirme a data com o terapeuta.")
    therapist: Any = (
        ctx.user if is_limited(ctx.membership, "scheduling") else (patient.therapist or ctx.user)
    )
    try:
        minutes = int(args.get("duracao_minutos") or getattr(therapist, "default_session_duration", 0) or 50)
    except (TypeError, ValueError):
        minutes = 50
    minutes = max(15, min(240, minutes))
    end = start + timedelta(minutes=minutes)
    modality = "online" if str(args.get("modalidade") or "").lower().startswith("on") else "in_person"
    value = patient.session_value or getattr(therapist, "default_session_value", None) or Decimal("0")
    conflict = (
        _appointments(ctx)
        .filter(therapist=therapist, start_time__lt=end, end_time__gt=start)
        .exclude(status__in=[Appointment.Status.CANCELLED, Appointment.Status.RESCHEDULED])
        .first()
    )
    summary = [
        f"Paciente: {ctx.tokens.token(patient.pk)}",
        f"Quando: {_when(start)} até {timezone.localtime(end):%H:%M} ({minutes} min)",
        f"Modalidade: {dict(Appointment.Modality.choices)[modality]}",
        f"Valor: {_money(value)}",
    ]
    if conflict:
        summary.append(f"Atenção: já existe sessão nesse horário (id {conflict.pk}, {ctx.tokens.token(conflict.patient_id)}).")
    return _propose(
        ctx,
        kind="agendar",
        title="Agendar sessão",
        summary=summary,
        payload={
            "patient": patient.pk,
            "therapist": therapist.pk,
            "start_time": start.isoformat(),
            "end_time": end.isoformat(),
            "modality": modality,
            "appointment_type": "psychotherapy",
            "session_value": f"{Decimal(value):.2f}",
        },
    )


def propor_remarcacao(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    appointment = _appointment(ctx, args.get("sessao_id"))
    if appointment.status in {Appointment.Status.COMPLETED, Appointment.Status.MISSED, Appointment.Status.CANCELLED}:
        raise ToolError("Essa sessão já foi finalizada ou cancelada e não pode ser remarcada.")
    start = _aware(_date(args.get("data"), "a nova data"), _time(args.get("hora")))
    if start < timezone.now():
        raise ToolError("O novo horário já passou.")
    end = start + (appointment.end_time - appointment.start_time)
    conflict = (
        _appointments(ctx)
        .filter(therapist=appointment.therapist, start_time__lt=end, end_time__gt=start)
        .exclude(pk=appointment.pk)
        .exclude(status__in=[Appointment.Status.CANCELLED, Appointment.Status.RESCHEDULED])
        .first()
    )
    summary = [
        f"Paciente: {ctx.tokens.token(appointment.patient_id)}",
        f"De: {_when(appointment.start_time)}",
        f"Para: {_when(start)} até {timezone.localtime(end):%H:%M}",
    ]
    if conflict:
        summary.append(f"Atenção: já existe sessão nesse horário (id {conflict.pk}).")
    return _propose(
        ctx,
        kind="remarcar",
        title="Remarcar sessão",
        summary=summary,
        payload={"start_time": start.isoformat(), "end_time": end.isoformat()},
        target=appointment.pk,
    )


def propor_cancelamento(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    appointment = _appointment(ctx, args.get("sessao_id"))
    if appointment.status in {Appointment.Status.COMPLETED, Appointment.Status.MISSED, Appointment.Status.CANCELLED}:
        raise ToolError("Essa sessão já foi finalizada ou cancelada.")
    reason = " ".join(str(args.get("motivo") or "").split())[:200] or "Desmarcada a pedido"
    return _propose(
        ctx,
        kind="cancelar",
        title="Desmarcar sessão",
        summary=[
            f"Paciente: {ctx.tokens.token(appointment.patient_id)}",
            f"Sessão: {_when(appointment.start_time)}",
            f"Motivo: {reason}",
        ],
        payload={"cancellation_reason": reason},
        target=appointment.pk,
    )
