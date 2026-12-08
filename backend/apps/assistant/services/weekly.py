"""Resumo da semana, sem IA.

Mesma linha do resumo do dia: números calculados no banco, com o recorte das
telas (clínica, papel e terapeuta), e cada bloco só aparece para quem tem a
permissão correspondente. Não há nome de paciente nem nada clínico, então o
mesmo texto pode servir de resposta à ferramenta ``resumo_semanal`` da Lia.

"Semana" é de segunda a domingo. O resumo olha a última semana completa,
compara com a anterior e mostra o que ainda vem na semana atual.
"""

from __future__ import annotations

from collections import Counter
from datetime import date, timedelta
from decimal import Decimal

from django.utils import timezone

from apps.organizations.permissions.capabilities import has_capability

from .context import _money
from .tools import ToolContext, _appointments, _aware, _patients

SECTIONS = ("sessions", "finances", "patients", "forms", "current")


def week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _label(start: date, end: date) -> str:
    return f"{start:%d/%m} a {end:%d/%m}"


def _change(current: Decimal | int, previous: Decimal | int) -> int | None:
    """Variação percentual inteira; sem base de comparação, ``None``."""

    if not previous:
        return None
    return round((Decimal(current) - Decimal(previous)) * 100 / Decimal(previous))


def _session_counts(ctx: ToolContext, start: date, end: date) -> Counter:
    queryset = _appointments(ctx).filter(start_time__gte=_aware(start), start_time__lt=_aware(end + timedelta(days=1)))
    return Counter(queryset.values_list("status", flat=True))


def build_weekly_summary(
    *, user, organization, membership, today: date | None = None, sections: set[str] | None = None
) -> dict:
    today = today or timezone.localdate()
    current_start = week_start(today)
    start = current_start - timedelta(days=7)
    end = current_start - timedelta(days=1)
    previous_start, previous_end = start - timedelta(days=7), start - timedelta(days=1)
    result: dict = {
        "week": {"start": start.isoformat(), "end": end.isoformat(), "label": _label(start, end)},
        "sessions": None,
        "finances": None,
        "patients": None,
        "forms": None,
        "current": None,
    }
    if organization is None or membership is None:
        return result

    wanted = set(SECTIONS) if sections is None else sections
    can = lambda capability: has_capability(membership, capability)  # noqa: E731
    ctx = ToolContext(user=user, organization=organization, membership=membership, tokens=None, sources=set())  # type: ignore[arg-type]

    if "sessions" in wanted and can("scheduling.view"):
        counts = _session_counts(ctx, start, end)
        previous = _session_counts(ctx, previous_start, previous_end)
        done, missed = counts.get("completed", 0), counts.get("missed", 0)
        result["sessions"] = {
            "completed": done,
            "missed": missed,
            "cancelled": counts.get("cancelled", 0),
            "attendance_rate": round(done * 100 / (done + missed)) if done + missed else None,
            "previous_completed": previous.get("completed", 0),
            "completed_change": _change(done, previous.get("completed", 0)),
        }

    if "current" in wanted and can("scheduling.view"):
        from apps.scheduling.models import Appointment

        current_end = current_start + timedelta(days=6)
        upcoming = _appointments(ctx).filter(
            start_time__gte=timezone.now(),
            start_time__lt=_aware(current_end + timedelta(days=1)),
            status__in=[Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED],
        )
        result["current"] = {
            "label": _label(current_start, current_end),
            "scheduled": upcoming.count(),
            "unconfirmed": upcoming.filter(status=Appointment.Status.SCHEDULED).count(),
        }

    if "finances" in wanted and can("finances.view"):
        from apps.finances.selectors import financial_summary

        def received(first: date, last: date) -> dict:
            return financial_summary(
                user=user, organization=organization, membership=membership, start_date=first, end_date=last
            )

        week, before = received(start, end), received(previous_start, previous_end)
        result["finances"] = {
            "received": _money(week["received"]),
            "received_count": week["received_count"],
            "previous_received": _money(before["received"]),
            "received_change": _change(week["received"] or 0, before["received"] or 0),
        }

    if "patients" in wanted and can("patients.view"):
        result["patients"] = {
            "new": _patients(ctx)
            .filter(created_at__gte=_aware(start), created_at__lt=_aware(end + timedelta(days=1)))
            .count()
        }

    if "forms" in wanted and can("forms.view"):
        from apps.forms.selectors.submissions import submissions_for_user

        result["forms"] = {
            "submitted": submissions_for_user(user=user, organization=organization)
            .filter(submitted_at__gte=_aware(start), submitted_at__lt=_aware(end + timedelta(days=1)))
            .count()
        }

    return result


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def _versus(change: int | None, previous: str) -> str:
    if change is None:
        return ""
    if change == 0:
        return f" (igual à semana anterior, {previous})"
    return f" ({'+' if change > 0 else ''}{change}% sobre a semana anterior, {previous})"


def weekly_text(data: dict) -> str:
    """O resumo em frases curtas, para a Lia usar como fonte."""

    lines = [f"Semana de {data['week']['label']} (segunda a domingo)."]
    sessions = data.get("sessions")
    if sessions:
        text = (
            f"Sessões: {sessions['completed']} realizadas, {sessions['missed']} faltas, "
            f"{sessions['cancelled']} canceladas"
        )
        text += _versus(sessions["completed_change"], f"{sessions['previous_completed']} realizadas")
        if sessions["attendance_rate"] is not None:
            text += f". Comparecimento: {sessions['attendance_rate']}%"
        lines.append(text + ".")
    finances = data.get("finances")
    if finances:
        lines.append(
            f"Recebido: {finances['received']} em {_plural(finances['received_count'], 'pagamento', 'pagamentos')}"
            + _versus(finances["received_change"], finances["previous_received"])
            + "."
        )
    if data.get("patients"):
        lines.append(f"Pacientes novos: {data['patients']['new']}.")
    if data.get("forms"):
        lines.append(f"Formulários respondidos: {data['forms']['submitted']}.")
    current = data.get("current")
    if current:
        lines.append(
            f"Semana atual ({current['label']}): {_plural(current['scheduled'], 'sessão marcada', 'sessões marcadas')} "
            f"daqui em diante, {current['unconfirmed']} sem confirmação."
        )
    return " ".join(lines)
