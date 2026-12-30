"""Resumo do dia e sugestões, sem IA.

Calculado direto no banco, com o mesmo recorte das telas, e mostrado só para
quem pediu: nada daqui vai para o provedor de IA.
"""

from __future__ import annotations

from datetime import timedelta

from django.utils import timezone

from .context import WEEKDAYS
from .suggestions import build_suggestions
from .tools import ToolContext, _appointments


def build_briefing(*, user, organization, membership) -> dict:
    now = timezone.localtime()
    result: dict = {"date": f"{WEEKDAYS[now.weekday()]} {now:%d/%m}", "today": [], "alerts": []}
    if organization is None or membership is None:
        return result

    ctx = ToolContext(user=user, organization=organization, membership=membership, tokens=None, sources=set())  # type: ignore[arg-type]
    if ctx.can("scheduling.view"):
        result["today"] = _today(ctx, now)
    result["alerts"] = build_suggestions(ctx, now)
    return result


def _today(ctx: ToolContext, now) -> list[dict]:
    from apps.scheduling.models import Appointment

    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    sessions = (
        _appointments(ctx)
        .select_related("patient")
        .filter(start_time__gte=start, start_time__lt=start + timedelta(days=1))
        .exclude(status__in=[Appointment.Status.CANCELLED, Appointment.Status.RESCHEDULED])
        .order_by("start_time")
    )
    return [
        {
            "id": item.pk,
            "time": f"{timezone.localtime(item.start_time):%H:%M}",
            "patient": item.patient.display_name if item.patient_id else "",
            "status": item.get_status_display(),
            "modality": item.get_modality_display(),
            "past": item.end_time < now,
        }
        for item in sessions[:20]
    ]
