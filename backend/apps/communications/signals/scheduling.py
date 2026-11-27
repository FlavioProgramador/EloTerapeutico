from __future__ import annotations

from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from django.utils import timezone

from apps.communications.models import PublicCommunicationActionToken
from apps.communications.services import (
    cancel_pending_for_source,
    emit_domain_event,
    has_pending_automation_runs,
    issue_appointment_action_links,
)
from apps.scheduling.models import Appointment

from .common import (
    appointment_reminder_version,
    capture_previous,
    has_active_automation,
)

SOURCE_OBJECT_TYPE = "agenda.Appointment"
REMINDER_STATUSES = {
    Appointment.Status.SCHEDULED,
    Appointment.Status.CONFIRMED,
}


def _revoke_open_tokens(appointment) -> None:
    PublicCommunicationActionToken.objects.filter(
        owner=appointment.therapist,
        appointment=appointment,
        used_at__isnull=True,
        revoked_at__isnull=True,
    ).update(revoked_at=timezone.now())


def _emit(appointment, event_type: str, *, variables, version: str) -> None:
    emit_domain_event(
        owner=appointment.therapist,
        event_type=event_type,
        organization=appointment.organization,
        patient=appointment.patient,
        appointment=appointment,
        source_object_type=SOURCE_OBJECT_TYPE,
        source_object_id=str(appointment.pk),
        variables=variables,
        event_version=version,
    )


def _reminder_pending(appointment) -> bool:
    return appointment.status in REMINDER_STATUSES and has_pending_automation_runs(
        owner=appointment.therapist,
        event_type="appointment.reminder_due",
        organization=appointment.organization,
        source_object_id=str(appointment.pk),
        event_version=appointment_reminder_version(appointment),
    )


@receiver(pre_save, sender=Appointment)
def capture_appointment_previous_state(sender, instance, **kwargs):
    capture_previous(
        sender,
        instance,
        ("start_time", "end_time", "status", "updated_at"),
        "_communications_previous_state",
    )


@receiver(post_save, sender=Appointment)
def enqueue_appointment_communications(sender, instance, created, **kwargs):
    previous = getattr(instance, "_communications_previous_state", None)

    def dispatch_event():
        version = instance.updated_at.isoformat() if instance.updated_at else "1"
        reminder_version = appointment_reminder_version(instance)
        organization = instance.organization
        rescheduled = bool(
            previous and previous["start_time"] != instance.start_time
        )
        status_changed = bool(previous and previous["status"] != instance.status)

        if created or rescheduled:
            if rescheduled:
                # O lembrete antigo e os links antigos deixam de valer.
                cancel_pending_for_source(
                    owner=instance.therapist,
                    source_event_prefix="appointment.",
                    source_object_type=SOURCE_OBJECT_TYPE,
                    source_object_id=str(instance.pk),
                    organization=organization,
                )
                _revoke_open_tokens(instance)
            main_event = "appointment.created" if created else "appointment.rescheduled"
            main_active = has_active_automation(
                instance.therapist,
                main_event,
                organization,
            )
            reminder_pending = _reminder_pending(instance)
            # Os links públicos só são emitidos quando alguma mensagem vai usá-los.
            links = (
                issue_appointment_action_links(
                    instance.therapist,
                    instance.patient,
                    instance,
                )
                if main_active or reminder_pending
                else {}
            )
            if main_active:
                _emit(instance, main_event, variables=links, version=version)
            if reminder_pending:
                _emit(
                    instance,
                    "appointment.reminder_due",
                    variables=links,
                    version=reminder_version,
                )
            if created:
                return

        if not status_changed:
            return
        if instance.status == Appointment.Status.CANCELLED:
            cancel_pending_for_source(
                owner=instance.therapist,
                source_event_prefix="appointment.",
                source_object_type=SOURCE_OBJECT_TYPE,
                source_object_id=str(instance.pk),
                organization=organization,
            )
            _revoke_open_tokens(instance)
            if has_active_automation(
                instance.therapist,
                "appointment.canceled",
                organization,
            ):
                _emit(
                    instance,
                    "appointment.canceled",
                    variables={},
                    version=version,
                )
        elif instance.status == Appointment.Status.CONFIRMED:
            _emit(
                instance,
                "appointment.confirmed",
                variables={},
                version=version,
            )
        elif instance.status not in REMINDER_STATUSES:
            # Sessão realizada, falta ou substituída por outra: lembretes que
            # ainda estavam na fila não fazem mais sentido.
            cancel_pending_for_source(
                owner=instance.therapist,
                source_event_prefix="appointment.reminder_due",
                source_object_type=SOURCE_OBJECT_TYPE,
                source_object_id=str(instance.pk),
                organization=organization,
            )

    transaction.on_commit(dispatch_event)
