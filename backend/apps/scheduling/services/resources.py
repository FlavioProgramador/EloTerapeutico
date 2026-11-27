"""Criação de recursos derivados de consultas com tenant explícito."""

from datetime import timedelta

from django.core.exceptions import ValidationError
from django.utils import timezone

from apps.scheduling.models import (
    Appointment,
    AppointmentReminder,
    PackageSession,
    PatientPackage,
    TelemedicineRoom,
)


def mask_phone(value: str) -> str:
    digits = "".join(char for char in (value or "") if char.isdigit())
    return f"***{digits[-4:]}" if len(digits) >= 4 else "não informado"


def create_appointment_resources(
    appointment: Appointment,
    *,
    send_whatsapp_reminder: bool = False,
    package: PatientPackage | None = None,
) -> None:
    """Cria recursos derivados sem realizar envio externo na requisição."""

    if package:
        if (
            package.organization_id != appointment.organization_id
            or package.patient_id != appointment.patient_id
            or package.therapist_id != appointment.therapist_id
        ):
            raise ValidationError("O pacote não pertence ao tenant, paciente e profissional informados.")
        package.consume()
        PackageSession.objects.create(
            organization=appointment.organization,
            package=package,
            appointment=appointment,
            scheduled_for=appointment.start_time,
            status=PackageSession.Status.SCHEDULED,
            consumed=True,
        )

    if appointment.modality in {
        Appointment.Modality.ONLINE,
        Appointment.Modality.HYBRID,
    }:
        TelemedicineRoom.objects.get_or_create(
            appointment=appointment,
            defaults={
                "organization": appointment.organization,
                "expires_at": appointment.end_time + timedelta(hours=2),
                "status": TelemedicineRoom.Status.AVAILABLE,
            },
        )

    if send_whatsapp_reminder:
        schedule_appointment_reminder(appointment)


def reminder_lead_minutes(therapist) -> int:
    """Antecedência do lembrete definida pelo profissional (padrão: 24 horas)."""

    from apps.users.models import PracticeSettings

    practice = PracticeSettings.objects.filter(user=therapist).only("reminder_minutes").first()
    return practice.reminder_minutes if practice and practice.reminder_minutes else 1440


def _reminder_time(appointment: Appointment, lead_minutes: int):
    return max(appointment.start_time - timedelta(minutes=lead_minutes), timezone.now())


def schedule_appointment_reminder(appointment: Appointment) -> AppointmentReminder | None:
    """Coloca o lembrete por WhatsApp na fila, sem enviar nada na requisição.

    Respeita a escolha do paciente (``reminders_enabled``): quem pediu para não
    receber lembretes não entra na fila, mesmo que a opção venha marcada.
    Uma consulta tem no máximo um lembrete pendente por canal.
    """

    patient = appointment.patient
    if not patient.reminders_enabled:
        return None
    if appointment.status in {Appointment.Status.CANCELLED, Appointment.Status.COMPLETED, Appointment.Status.MISSED}:
        return None
    existing = appointment.reminders.filter(
        channel=AppointmentReminder.Channel.WHATSAPP,
        status=AppointmentReminder.Status.PENDING,
    ).first()
    if existing:
        return existing
    phone = patient.whatsapp or patient.phone
    return AppointmentReminder.objects.create(
        organization=appointment.organization,
        appointment=appointment,
        channel=AppointmentReminder.Channel.WHATSAPP,
        scheduled_for=_reminder_time(appointment, reminder_lead_minutes(appointment.therapist)),
        recipient_masked=mask_phone(phone),
    )


def reschedule_pending_reminders(appointment: Appointment) -> int:
    """Acompanha a nova data da consulta nos lembretes que ainda não saíram."""

    pending = list(appointment.reminders.filter(status=AppointmentReminder.Status.PENDING))
    if not pending:
        return 0
    scheduled_for = _reminder_time(appointment, reminder_lead_minutes(appointment.therapist))
    for reminder in pending:
        reminder.scheduled_for = scheduled_for
        reminder.save(update_fields=["scheduled_for", "updated_at"])
    return len(pending)


def cancel_pending_reminders(appointment: Appointment) -> int:
    """Tira da fila os lembretes de uma consulta cancelada."""

    return appointment.reminders.filter(status=AppointmentReminder.Status.PENDING).update(
        status=AppointmentReminder.Status.CANCELLED,
        updated_at=timezone.now(),
    )
