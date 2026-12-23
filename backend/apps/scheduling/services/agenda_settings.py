"""Configuração da Agenda do usuário: expediente, ritmo das sessões e visual.

Reaproveita os modelos que já existiam (``WorkingHours``, ``PracticeSettings`` e
``User.default_session_duration``) e acrescenta ``AgendaPreferences`` para o que
é só conforto de leitura. Tudo é gravado numa transação, sempre para o próprio
usuário autenticado.
"""

from __future__ import annotations

from datetime import datetime, time

from django.db import transaction
from django.utils import timezone

from apps.organizations.selectors.clinic import get_clinic_profile
from apps.scheduling.models import AgendaPreferences
from apps.users.models import PracticeSettings, WorkingHours

# Expediente usado enquanto o profissional não configurou nenhum dia:
# segunda a sexta, das 8h às 18h. Assim os horários livres funcionam desde o
# primeiro acesso, e o painel de preferências já abre preenchido.
DEFAULT_WORKING_DAYS = (0, 1, 2, 3, 4)
DEFAULT_START = time(8, 0)
DEFAULT_END = time(18, 0)


def default_working_hours() -> list[dict]:
    return [
        {
            "weekday": weekday,
            "start_time": DEFAULT_START,
            "end_time": DEFAULT_END,
            "is_active": weekday in DEFAULT_WORKING_DAYS,
        }
        for weekday in range(7)
    ]


def working_window(therapist, weekday: int, *, organization=None) -> tuple[time, time] | None:
    """Janela do dia: a do profissional, senão o funcionamento da clínica, senão o padrão."""

    rows = list(WorkingHours.objects.filter(therapist=therapist))
    hours = get_clinic_profile(organization).opening_hours if organization and not rows else []
    if hours:
        for item in hours:
            if item["weekday"] == weekday:
                return time.fromisoformat(item["start"]), time.fromisoformat(item["end"])
        return None
    if not rows:
        if weekday in DEFAULT_WORKING_DAYS:
            return DEFAULT_START, DEFAULT_END
        return None
    for row in rows:
        if row.weekday == weekday and row.is_active:
            return row.start_time, row.end_time
    return None


def active_working_hours(therapist) -> dict[int, WorkingHours]:
    """Expediente próprio do profissional por dia da semana, só os dias ativos."""

    return {row.weekday: row for row in WorkingHours.objects.filter(therapist=therapist, is_active=True)}


def working_hours_exceeded(hours: dict[int, WorkingHours], start: datetime, end: datetime) -> str:
    """Janela do dia ("09:00–18:00") quando a sessão não cabe nela; vazio quando pode.

    Regra única da sessão avulsa e das séries. Diferente de ``working_window``, que só
    sugere horários livres: dia sem expediente próprio ativo não impede marcar à mão.
    """

    local_start, local_end = timezone.localtime(start), timezone.localtime(end)
    row = hours.get(local_start.weekday())
    if row and (
        local_start.time() < row.start_time
        or local_end.time() > row.end_time
        # Quem termina em outro dia já passou do fim do expediente, qualquer que seja a hora.
        or local_end.date() != local_start.date()
    ):
        return f"{row.start_time:%H:%M}–{row.end_time:%H:%M}"
    return ""


def _working_hours_payload(user) -> tuple[list[dict], bool]:
    rows = {row.weekday: row for row in WorkingHours.objects.filter(therapist=user)}
    if not rows:
        return default_working_hours(), False
    payload = []
    for weekday in range(7):
        row = rows.get(weekday)
        payload.append(
            {
                "weekday": weekday,
                "start_time": row.start_time if row else DEFAULT_START,
                "end_time": row.end_time if row else DEFAULT_END,
                "is_active": bool(row and row.is_active),
            }
        )
    return payload, True


def clinic_agenda(organization) -> dict:
    """Regras da agenda que valem para toda a clínica (editadas em Configurações)."""

    profile = get_clinic_profile(organization)
    end = profile.day_end
    return {
        "grid_minutes": profile.grid_minutes,
        "day_start_hour": profile.day_start.hour,
        "day_end_hour": min(end.hour + (1 if end.minute else 0), 24),
        "alert_conflicts": profile.alert_conflicts,
    }


def get_agenda_settings(user) -> dict:
    practice = PracticeSettings.objects.filter(user=user).first()
    preferences = AgendaPreferences.objects.filter(user=user).first() or AgendaPreferences(user=user)
    working_hours, configured = _working_hours_payload(user)
    return {
        "working_hours": working_hours,
        "working_hours_configured": configured,
        "session_duration": user.default_session_duration or 50,
        "interval_minutes": practice.appointment_interval_minutes if practice else 0,
        "minimum_notice_hours": practice.minimum_booking_notice_hours if practice else 0,
        "reminders_enabled": practice.reminders_enabled if practice else True,
        "reminder_minutes": practice.reminder_minutes if practice else 1440,
        "preferences": {
            "default_view": preferences.default_view,
            "week_starts_on": preferences.week_starts_on,
            "day_start_hour": preferences.day_start_hour,
            "day_end_hour": preferences.day_end_hour,
            "show_cancelled": preferences.show_cancelled,
            "hide_past": preferences.hide_past,
            "compact": preferences.compact,
        },
    }


@transaction.atomic
def update_agenda_settings(*, user, data: dict) -> dict:
    """Grava só as partes enviadas; o resto fica como está."""

    if "working_hours" in data:
        for item in data["working_hours"]:
            WorkingHours.objects.update_or_create(
                therapist=user,
                weekday=item["weekday"],
                defaults={
                    "start_time": item["start_time"],
                    "end_time": item["end_time"],
                    "is_active": item["is_active"],
                },
            )

    if "session_duration" in data:
        user.default_session_duration = data["session_duration"]
        user.save(update_fields=["default_session_duration"])

    practice_fields = {
        "interval_minutes": "appointment_interval_minutes",
        "minimum_notice_hours": "minimum_booking_notice_hours",
        "reminders_enabled": "reminders_enabled",
        "reminder_minutes": "reminder_minutes",
    }
    practice_changes = {target: data[source] for source, target in practice_fields.items() if source in data}
    if practice_changes:
        practice, _ = PracticeSettings.objects.select_for_update().get_or_create(
            user=user,
            defaults={
                "trade_name": user.clinic_name,
                "email": user.email,
                "timezone": user.timezone,
            },
        )
        for field, value in practice_changes.items():
            setattr(practice, field, value)
        practice.save(update_fields=[*practice_changes, "updated_at"])

    if "preferences" in data:
        preferences, _ = AgendaPreferences.objects.select_for_update().get_or_create(user=user)
        for field, value in data["preferences"].items():
            setattr(preferences, field, value)
        preferences.full_clean(exclude=["user"])
        preferences.save()

    return get_agenda_settings(user)
