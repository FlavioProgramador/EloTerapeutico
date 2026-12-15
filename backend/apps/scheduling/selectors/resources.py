"""QuerySets de recursos auxiliares de scheduling."""

from django.db.models import Count, F, OuterRef, Q, Subquery
from django.utils import timezone

from apps.scheduling.models import (
    Appointment,
    AppointmentRecurrence,
    AppointmentReminder,
    PackageSession,
    PatientPackage,
    Room,
    ScheduleBlock,
    TelemedicineRoom,
)


def schedule_blocks_queryset():
    return ScheduleBlock.objects.select_related("therapist", "created_by")


def rooms_queryset():
    return Room.objects.select_related("therapist")


def rooms_for(therapist, queryset=None):
    """Salas que o profissional pode usar: as dele e as da clínica."""

    queryset = rooms_queryset() if queryset is None else queryset
    return queryset.filter(Q(therapist=therapist) | Q(therapist__isnull=True))


def patient_packages_queryset():
    return PatientPackage.objects.select_related(
        "patient",
        "therapist",
        "created_by",
    ).prefetch_related("package_sessions__appointment")


def package_sessions_queryset():
    return PackageSession.objects.select_related(
        "package",
        "package__therapist",
        "appointment",
    )


def recurrences_queryset():
    return AppointmentRecurrence.objects.select_related(
        "organization",
        "patient",
        "therapist",
        "room",
    )


def upcoming_occurrences(appointments):
    """Sessões da série que ainda vão acontecer, da mais próxima para a mais distante."""

    return appointments.filter(
        start_time__gte=timezone.now(),
        status__in=[Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED],
    ).order_by("start_time")


def annotate_recurrence_progress(queryset):
    """Totais e próxima sessão na própria consulta da lista, sem carregar as sessões.

    Só para leitura: depois de alterar a série, os valores anotados ficam velhos.
    """

    upcoming = upcoming_occurrences(
        Appointment.objects.filter(recurrence=OuterRef("pk"), organization=OuterRef("organization"))
    )
    return queryset.annotate(
        annotated_occurrences=Count("appointments", distinct=True),
        annotated_completed=Count(
            "appointments",
            filter=Q(
                appointments__organization=F("organization"),
                appointments__status=Appointment.Status.COMPLETED,
            ),
            distinct=True,
        ),
        annotated_next_id=Subquery(upcoming.values("pk")[:1]),
        annotated_next_at=Subquery(upcoming.values("start_time")[:1]),
    ).order_by("-created_at")  # a contagem descarta a ordem padrão do modelo


def telemedicine_rooms_queryset():
    return TelemedicineRoom.objects.select_related(
        "organization",
        "organization__settings",
        "appointment",
        "appointment__patient",
        "appointment__therapist",
    ).prefetch_related(
        "invitations",
        "participant_sessions",
    )


def appointment_reminders_queryset():
    return AppointmentReminder.objects.select_related(
        "appointment",
        "appointment__therapist",
        "appointment__patient",
    ).order_by("scheduled_for", "id")


__all__ = [
    "appointment_reminders_queryset",
    "package_sessions_queryset",
    "patient_packages_queryset",
    "annotate_recurrence_progress",
    "recurrences_queryset",
    "upcoming_occurrences",
    "rooms_queryset",
    "schedule_blocks_queryset",
    "telemedicine_rooms_queryset",
]
