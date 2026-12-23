"""Casos de uso de recorrência da Agenda com isolamento por tenant."""

from __future__ import annotations

import calendar
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.scheduling.exceptions import InvalidRecurrenceScopeError, RecurrenceConflictError
from apps.scheduling.models import Appointment, AppointmentRecurrence, AppointmentReminder, PatientPackage, Room
from apps.scheduling.services.agenda_settings import active_working_hours, working_hours_exceeded
from apps.scheduling.services.catalogs import default_service_type
from apps.scheduling.services.resources import create_appointment_resources, reschedule_pending_reminders


def add_months(value: date, months: int) -> date:
    month_index = value.month - 1 + months
    year = value.year + month_index // 12
    month = month_index % 12 + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def recurrence_dates(rule: AppointmentRecurrence, limit: int | None = None):
    """Gera datas da recorrência com limite defensivo."""

    max_items = min(limit or rule.max_occurrences or 12, 365)
    current = rule.starts_on
    produced = 0
    weekdays = sorted({int(day) for day in (rule.weekdays or []) if 0 <= int(day) <= 6})
    interval = max(rule.interval or 1, 1)
    # Semana de referência (segunda-feira) para "a cada N semanas" nos dias escolhidos.
    anchor_week = rule.starts_on - timedelta(days=rule.starts_on.weekday())
    # Trava defensiva: dias específicos avançam de um em um dia.
    max_steps = 366 * 5
    steps = 0

    while produced < max_items and steps < max_steps:
        steps += 1
        if rule.ends_on and current > rule.ends_on:
            break
        custom_days = rule.frequency == AppointmentRecurrence.Frequency.CUSTOM and weekdays
        include = not (custom_days and current.weekday() not in weekdays)
        if include and custom_days and interval > 1:
            include = ((current - anchor_week).days // 7) % interval == 0
        if include:
            yield current
            produced += 1

        if rule.frequency == AppointmentRecurrence.Frequency.MONTHLY:
            current = add_months(current, max(rule.interval, 1))
        elif rule.frequency == AppointmentRecurrence.Frequency.BIWEEKLY:
            current += timedelta(weeks=2 * max(rule.interval, 1))
        elif rule.frequency == AppointmentRecurrence.Frequency.CUSTOM and weekdays:
            current += timedelta(days=1)
        else:
            current += timedelta(weeks=max(rule.interval, 1))


def combine_local(rule: AppointmentRecurrence, target_date: date) -> datetime:
    tz = ZoneInfo(rule.timezone_name or "America/Sao_Paulo")
    # Ida e volta por UTC: um horário que não existe (o relógio pula na entrada do horário
    # de verão) vira o instante real correspondente, em vez de um horário de parede inválido.
    return datetime.combine(target_date, rule.start_time, tzinfo=tz).astimezone(UTC).astimezone(tz)


def combine_local_date(rule: AppointmentRecurrence, value: datetime) -> date:
    """Data local da sessão no fuso da série (evita trocar de dia perto da meia-noite)."""

    tz = ZoneInfo(rule.timezone_name or "America/Sao_Paulo")
    return value.astimezone(tz).date()


def as_time(value):
    if isinstance(value, str):
        for pattern in ("%H:%M", "%H:%M:%S"):
            try:
                return datetime.strptime(value, pattern).time()
            except ValueError:
                continue
        raise ValidationError({"start_time": "Horário inválido. Use HH:MM."})
    return value


def _occurrence_bounds(rule: AppointmentRecurrence, target_date: date) -> tuple[datetime, datetime]:
    start = combine_local(rule, target_date)
    # Duração em tempo real (UTC): somar no fuso local erra quando a sessão cruza a virada.
    end = (start.astimezone(UTC) + timedelta(minutes=rule.duration_minutes)).astimezone(start.tzinfo)
    return start, end


def _raise_outside_working_hours(outside: dict[date, str]) -> None:
    found = [f"{day:%d/%m/%Y} ({window})" for day, window in outside.items()]
    extra = f" e mais {len(found) - 5}" if len(found) > 5 else ""
    raise ValidationError({"start_time": f"A série tem datas fora do expediente: {', '.join(found[:5])}{extra}."})


@transaction.atomic
def generate_recurrence_appointments(
    rule: AppointmentRecurrence,
    *,
    first_appointment: Appointment | None = None,
    conflict_strategy: str = "error",
    send_whatsapp_reminder: bool = False,
    package: PatientPackage | None = None,
    skipped: list[dict[str, str]] | None = None,
) -> list[Appointment]:
    """Materializa ocorrências futuras de uma série dentro do mesmo tenant.

    Datas fora do expediente ou com conflito impedem a série; com ``conflict_strategy="skip"``
    só ficam de fora e, se ``skipped`` for passado, são anotadas nele com o motivo.
    """

    if rule.patient.organization_id != rule.organization_id:
        raise ValidationError("A recorrência e o paciente pertencem a organizações diferentes.")
    if package and package.organization_id != rule.organization_id:
        raise ValidationError("O pacote pertence a outra organização.")

    created: list[Appointment] = []
    first_date = combine_local_date(rule, first_appointment.start_time) if first_appointment else None

    occurrences = {
        target_date: _occurrence_bounds(rule, target_date)
        for target_date in recurrence_dates(rule)
        if target_date != first_date
    }
    hours = active_working_hours(rule.therapist)
    outside = {
        target_date: window
        for target_date, (start, end) in occurrences.items()
        if (window := working_hours_exceeded(hours, start, end))
    }
    if outside and conflict_strategy != "skip":
        _raise_outside_working_hours(outside)

    def skip(target_date: date, reason: str) -> None:
        if skipped is not None:
            skipped.append({"date": target_date.isoformat(), "reason": reason})

    for target_date, (start, end) in occurrences.items():
        if target_date in outside:
            skip(target_date, "working_hours")
            continue
        conflicts = Appointment.conflict_details(
            therapist=rule.therapist,
            patient=rule.patient,
            start_time=start,
            end_time=end,
            room=rule.room,
        )
        if any(conflicts.values()):
            if conflict_strategy == "skip":
                skip(target_date, "conflict")
                continue
            labels = ", ".join(key for key, value in conflicts.items() if value)
            raise ValidationError(f"A recorrência possui conflito em {target_date:%d/%m/%Y}: {labels}.")
        appointment = Appointment.objects.create(
            organization=rule.organization,
            patient=rule.patient,
            therapist=rule.therapist,
            start_time=start,
            end_time=end,
            status=Appointment.Status.SCHEDULED,
            modality=rule.modality,
            appointment_type=rule.appointment_type,
            service_type=rule.service_type,
            room=rule.room,
            session_value=rule.session_value,
            notes=rule.notes,
            origin=Appointment.Origin.RECURRENCE,
            is_recurring=True,
            recurrence=rule,
            recurrence_rule={
                AppointmentRecurrence.Frequency.WEEKLY: Appointment.RecurrenceRule.WEEKLY,
                AppointmentRecurrence.Frequency.BIWEEKLY: Appointment.RecurrenceRule.BIWEEKLY,
                AppointmentRecurrence.Frequency.MONTHLY: Appointment.RecurrenceRule.MONTHLY,
            }.get(rule.frequency, Appointment.RecurrenceRule.WEEKLY),
            parent_appointment=first_appointment,
            package=package,
            created_by=rule.created_by,
            updated_by=rule.created_by,
        )
        if first_appointment is not None:
            appointment.participants.set(first_appointment.participants.all())
        create_appointment_resources(
            appointment,
            send_whatsapp_reminder=send_whatsapp_reminder,
            package=package,
        )
        created.append(appointment)
    return created


@transaction.atomic
def set_recurrence_status(
    *,
    recurrence: AppointmentRecurrence,
    status: str,
) -> AppointmentRecurrence:
    recurrence = AppointmentRecurrence.objects.select_for_update().get(
        pk=recurrence.pk,
        organization=recurrence.organization,
    )
    recurrence.status = status
    recurrence.save(update_fields=["status", "updated_at"])
    return recurrence


@transaction.atomic
def end_recurrence(
    *,
    recurrence: AppointmentRecurrence,
    ends_on: date | None = None,
) -> AppointmentRecurrence:
    recurrence = AppointmentRecurrence.objects.select_for_update().get(
        pk=recurrence.pk,
        organization=recurrence.organization,
    )
    recurrence.status = AppointmentRecurrence.Status.ENDED
    recurrence.ends_on = ends_on or timezone.localdate()
    recurrence.save(update_fields=["status", "ends_on", "updated_at"])
    closing = recurrence.appointments.filter(
        organization=recurrence.organization,
        start_time__date__gt=recurrence.ends_on,
        status__in=[
            Appointment.Status.SCHEDULED,
            Appointment.Status.CONFIRMED,
        ],
    )
    AppointmentReminder.objects.filter(
        appointment__in=closing,
        status=AppointmentReminder.Status.PENDING,
    ).update(status=AppointmentReminder.Status.CANCELLED, updated_at=timezone.now())
    closing.update(
        status=Appointment.Status.CANCELLED,
        cancellation_reason="Recorrência encerrada.",
    )
    return recurrence


def _validate_moved_sessions(therapist, items: list[tuple[Appointment, datetime, datetime]]) -> None:
    """Recusa a alteração quando uma sessão que muda de horário não cabe no expediente.

    Sessão que fica onde está não é conferida: dá para editar o resto de uma série que
    já estava fora do expediente, mesmo quando a tela reenvia o horário sem mudá-lo.
    """

    hours = active_working_hours(therapist)
    outside = {
        start.date(): window
        for item, start, end in items
        if (item.start_time, item.end_time) != (start, end) and (window := working_hours_exceeded(hours, start, end))
    }
    if outside:
        _raise_outside_working_hours(outside)


@transaction.atomic
def apply_bulk_recurrence_change(
    *,
    actor,
    recurrence: AppointmentRecurrence,
    occurrence: Appointment,
    scope: str,
    changes: dict,
) -> AppointmentRecurrence:
    if scope not in {"following", "all"}:
        raise InvalidRecurrenceScopeError("Escopo inválido.")

    recurrence = AppointmentRecurrence.objects.select_for_update().get(
        pk=recurrence.pk,
        organization=recurrence.organization,
    )
    occurrence = recurrence.appointments.select_for_update().get(
        pk=occurrence.pk,
        organization=recurrence.organization,
    )
    target_rule = recurrence

    if scope == "following":
        target_rule = AppointmentRecurrence.objects.create(
            organization=recurrence.organization,
            patient=recurrence.patient,
            therapist=recurrence.therapist,
            frequency=changes.get("frequency", recurrence.frequency),
            interval=changes.get("interval", recurrence.interval),
            weekdays=changes.get("weekdays", recurrence.weekdays),
            starts_on=occurrence.start_time.date(),
            ends_on=changes.get("ends_on", recurrence.ends_on),
            max_occurrences=recurrence.max_occurrences,
            start_time=as_time(changes.get("start_time", recurrence.start_time)),
            duration_minutes=changes.get("duration_minutes", recurrence.duration_minutes),
            timezone_name=recurrence.timezone_name,
            modality=changes.get("modality", recurrence.modality),
            appointment_type=changes.get("appointment_type", recurrence.appointment_type),
            service_type=recurrence.service_type,
            room_id=changes.get("room", recurrence.room_id),
            session_value=changes.get("session_value", recurrence.session_value),
            notes=changes.get("notes", recurrence.notes),
            created_by=actor,
        )
        recurrence.ends_on = occurrence.start_time.date() - timedelta(days=1)
        recurrence.save(update_fields=["ends_on", "updated_at"])

    editable = recurrence.appointments.select_for_update().filter(
        organization=recurrence.organization,
        status__in=[
            Appointment.Status.SCHEDULED,
            Appointment.Status.CONFIRMED,
        ],
    )
    if scope == "following":
        editable = editable.filter(start_time__gte=occurrence.start_time)
    else:
        # "Todas" vale para as sessões que ainda vão acontecer; o histórico fica como está.
        editable = editable.filter(start_time__gte=min(occurrence.start_time, timezone.now()))

    new_time = as_time(changes.get("start_time")) or target_rule.start_time
    duration = int(changes.get("duration_minutes", target_rule.duration_minutes))
    items = []
    for item in editable.order_by("start_time"):
        new_start = timezone.localtime(item.start_time).replace(
            hour=new_time.hour,
            minute=new_time.minute,
            second=0,
            microsecond=0,
        )
        items.append((item, new_start, new_start + timedelta(minutes=duration)))
    if "start_time" in changes or "duration_minutes" in changes:
        _validate_moved_sessions(target_rule.therapist, items)

    new_service_type = (
        default_service_type(recurrence.organization, changes["appointment_type"])
        if "appointment_type" in changes
        else target_rule.service_type
    )
    for item, new_start, new_end in items:
        room_id = changes.get("room", target_rule.room_id)
        room = Room.objects.filter(
            pk=room_id,
            organization=target_rule.organization,
        ).first()
        conflicts = Appointment.conflict_details(
            therapist=target_rule.therapist,
            patient=target_rule.patient,
            start_time=new_start,
            end_time=new_end,
            room=room,
            exclude_id=item.pk,
        )
        if any(conflicts.values()):
            raise RecurrenceConflictError(f"Conflito ao alterar ocorrência de {new_start:%d/%m/%Y}.")
        item.start_time = new_start
        item.end_time = new_end
        item.room = room
        item.modality = changes.get("modality", target_rule.modality)
        item.appointment_type = changes.get("appointment_type", target_rule.appointment_type)
        if "appointment_type" in changes:
            item.service_type = new_service_type
        if "session_value" in changes:
            item.session_value = changes["session_value"]
        if "notes" in changes:
            item.notes = changes["notes"]
        item.recurrence = target_rule
        item.updated_by = actor
        previous_start = Appointment.objects.only("start_time").get(pk=item.pk).start_time
        item.save()
        if item.start_time != previous_start:
            reschedule_pending_reminders(item)

    for field in [
        "frequency",
        "interval",
        "weekdays",
        "ends_on",
        "duration_minutes",
        "modality",
        "appointment_type",
        "session_value",
        "notes",
    ]:
        if field in changes:
            setattr(target_rule, field, changes[field])
    target_rule.service_type = new_service_type
    if "start_time" in changes:
        target_rule.start_time = as_time(changes["start_time"])
    if "room" in changes:
        target_rule.room = Room.objects.filter(
            pk=changes["room"],
            organization=target_rule.organization,
        ).first()
    target_rule.save()
    return target_rule


def occurrence_changes(occurrence: Appointment, changes: dict) -> dict:
    """Traduz a alteração de uma série (hora e duração) para uma sessão avulsa."""

    data = {
        key: changes[key]
        for key in ("modality", "appointment_type", "room", "session_value", "notes")
        if key in changes
    }
    if "start_time" in changes or "duration_minutes" in changes:
        local = timezone.localtime(occurrence.start_time)
        new_time = as_time(changes.get("start_time")) or local.time()
        start = local.replace(hour=new_time.hour, minute=new_time.minute, second=0, microsecond=0)
        duration = int(changes.get("duration_minutes") or occurrence.duration_minutes or 50)
        data["start_time"] = start.isoformat()
        data["end_time"] = (start + timedelta(minutes=duration)).isoformat()
    return data
