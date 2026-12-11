"""Selectors de consultas da Agenda."""

from datetime import datetime, timedelta

from django.db.models import QuerySet

from apps.scheduling.models import Appointment


def appointment_queryset(*, include_details: bool = False) -> QuerySet[Appointment]:
    queryset = Appointment.objects.select_related(
        "service_type",
        "patient",
        "therapist",
        "room",
        "recurrence",
        "package",
        "telemedicine_room",
        "evolution",
        "evolution__clinical_data",
    )
    if include_details:
        queryset = queryset.prefetch_related("participants", "reminders")
    return queryset


AWAITING_OUTCOME_DAYS = 30


def appointments_awaiting_outcome(
    queryset: QuerySet[Appointment], *, now: datetime
) -> QuerySet[Appointment]:
    """Sessões que já terminaram e seguem agendadas ou confirmadas (sem realizada nem falta).

    Olha só os últimos ``AWAITING_OUTCOME_DAYS`` dias: o que é mais antigo já saiu da rotina.
    """

    return queryset.filter(
        status__in=[Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED],
        end_time__lte=now,
        end_time__gte=now - timedelta(days=AWAITING_OUTCOME_DAYS),
    ).order_by("start_time")
