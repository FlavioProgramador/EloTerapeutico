"""Cálculo somente leitura de horários disponíveis."""

from datetime import datetime, timedelta

from django.utils import timezone

from apps.organizations.selectors.clinic import closed_days
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, Room
from apps.scheduling.selectors.resources import rooms_for
from apps.users.models import PracticeSettings


def available_slots(
    *, therapist, target_date, duration: int, patient_id=None, room_id=None, organization=None
) -> list[dict[str, str]]:
    # Import tardio: o serviço de configuração importa modelos que dependem deste pacote.
    from apps.scheduling.services.agenda_settings import working_window

    if organization is not None and closed_days(organization, [target_date]):
        return []
    window = working_window(therapist, target_date.weekday(), organization=organization)
    if not window:
        return []

    tz = timezone.get_current_timezone()
    current = timezone.make_aware(datetime.combine(target_date, window[0]), tz)
    day_end = timezone.make_aware(datetime.combine(target_date, window[1]), tz)
    patient = Patient.objects.filter(pk=patient_id, therapist=therapist, deleted_at__isnull=True).first()
    room = rooms_for(therapist, Room.objects.filter(pk=room_id, is_active=True)).first()
    slots: list[dict[str, str]] = []
    practice = PracticeSettings.objects.filter(user=therapist).first()
    interval = practice.appointment_interval_minutes if practice else 0
    minimum_start = timezone.now() + timedelta(hours=practice.minimum_booking_notice_hours if practice else 0)

    # Passo menor quando o horário está ocupado, para achar o próximo encaixe
    # logo depois de uma sessão em horário quebrado (ex.: 9h10).
    retry_step = timedelta(minutes=15)
    while current + timedelta(minutes=duration) <= day_end:
        end = current + timedelta(minutes=duration)
        if current < minimum_start:
            current += retry_step
            continue
        conflicts = Appointment.conflict_details(
            therapist=therapist,
            patient=patient,
            start_time=current,
            end_time=end,
            room=room,
        )
        if (
            (bool(practice and practice.allow_overbooking) or not conflicts["therapist"])
            and not conflicts["room"]
            and not conflicts["block"]
            and (not patient or not conflicts["patient"])
        ):
            local_start = timezone.localtime(current, tz)
            local_end = timezone.localtime(end, tz)
            slots.append(
                {
                    "start": local_start.strftime("%H:%M"),
                    "end": local_end.strftime("%H:%M"),
                    "start_datetime": current.isoformat(),
                    "end_datetime": end.isoformat(),
                }
            )
            current = end + timedelta(minutes=interval)
        else:
            current += retry_step
    return slots
