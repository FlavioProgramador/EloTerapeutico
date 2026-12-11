"""Selectors públicos do domínio de scheduling."""

from .appointments import appointment_queryset, appointments_awaiting_outcome
from .availability import available_slots
from .conflicts import AppointmentConflictResult, get_appointment_conflicts
from .resources import (
    appointment_reminders_queryset,
    package_sessions_queryset,
    patient_packages_queryset,
    recurrences_queryset,
    rooms_for,
    rooms_queryset,
    schedule_blocks_queryset,
    telemedicine_rooms_queryset,
)
from .telemedicine import get_telemedicine_room_by_token
from .telemedicine_metrics import get_telemedicine_operational_metrics
from .users import get_accessible_therapist

__all__ = [
    "AppointmentConflictResult",
    "appointment_queryset",
    "appointments_awaiting_outcome",
    "appointment_reminders_queryset",
    "available_slots",
    "get_accessible_therapist",
    "get_appointment_conflicts",
    "get_telemedicine_operational_metrics",
    "get_telemedicine_room_by_token",
    "package_sessions_queryset",
    "patient_packages_queryset",
    "recurrences_queryset",
    "rooms_for",
    "rooms_queryset",
    "schedule_blocks_queryset",
    "telemedicine_rooms_queryset",
]
