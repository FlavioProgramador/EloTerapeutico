"""Casos de uso transacionais de consultas com tenant explícito."""

from __future__ import annotations

import logging
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import practicing_q
from apps.patients.models import Patient
from apps.scheduling.exceptions import CompletedAppointmentDeletionError
from apps.scheduling.integrations.finance import (
    apply_attendance_policy_transaction,
    cancel_appointment_transaction,
    create_appointment_transaction,
)
from apps.scheduling.models import (
    Appointment,
    AppointmentRecurrence,
    PackageSession,
    PatientPackage,
    Room,
    TelemedicineRoom,
)
from apps.scheduling.services.catalogs import default_service_type
from apps.scheduling.services.packages import (
    release_package_session,
    sync_package_session_status,
)
from apps.scheduling.services.recurrences import generate_recurrence_appointments
from apps.scheduling.services.resources import (
    cancel_pending_reminders,
    create_appointment_resources,
    reschedule_pending_reminders,
)

User = get_user_model()

logger = logging.getLogger(__name__)


def _raise_conflict_error(conflicts: dict[str, bool]) -> None:
    if not any(conflicts.values()):
        return
    labels = {
        "therapist": "profissional",
        "patient": "paciente",
        "room": "sala",
        "block": "bloqueio de agenda",
    }
    active = [labels[key] for key, value in conflicts.items() if value]
    raise ValidationError({"start_time": f"Conflito de horário com: {', '.join(active)}."})


def _lock_booking_resources(*, therapist, patient, participants, room):
    """Trava, sempre na mesma ordem, o que dois agendamentos simultâneos podem disputar.

    Profissional, pacientes (titular e participantes, por id) e sala. Sem isso, dois
    profissionais diferentes marcando o mesmo paciente ou a mesma sala no mesmo instante
    passavam os dois pela checagem de conflito.
    """

    locked_therapist = User.objects.select_for_update().get(pk=therapist.pk)
    patient_ids = sorted({item.pk for item in [patient, *participants] if item is not None})
    if patient_ids:
        list(Patient.objects.select_for_update().filter(pk__in=patient_ids).order_by("pk").values_list("pk", flat=True))
    if room is not None:
        list(Room.objects.select_for_update().filter(pk=room.pk).values_list("pk", flat=True))
    return locked_therapist


def _validate_locked_conflicts(
    *,
    organization,
    therapist,
    patient,
    participants,
    start,
    end,
    room,
    exclude_id=None,
    allowed: frozenset[str] = frozenset(),
) -> None:
    conflicts = Appointment.conflict_details(
        therapist=therapist,
        patient=patient,
        start_time=start,
        end_time=end,
        room=room,
        participants=participants,
        exclude_id=exclude_id,
    )
    _raise_conflict_error({key: value and key not in allowed for key, value in conflicts.items()})


def _validate_tenant_relations(*, organization, therapist, patient, participants, room, package):
    if patient.organization_id != organization.pk:
        raise ValidationError({"patient": "O paciente pertence a outra organização."})
    if any(item.organization_id != organization.pk for item in participants):
        raise ValidationError({"participants": "Todos os participantes devem pertencer à organização."})
    if room and room.organization_id != organization.pk:
        raise ValidationError({"room": "A sala pertence a outra organização."})
    if package and package.organization_id != organization.pk:
        raise ValidationError({"package": "O pacote pertence a outra organização."})
    if not OrganizationMembership.objects.filter(
        practicing_q(),
        organization=organization,
        user=therapist,
        status=OrganizationMembership.Status.ACTIVE,
    ).exists():
        raise ValidationError({"therapist": "O profissional não pertence à organização."})


@transaction.atomic
def create_appointment(*, actor, validated_data: dict) -> Appointment:
    organization = validated_data.get("organization")
    if organization is None:
        raise ValidationError({"organization": "Organização ativa obrigatória."})

    allowed = validated_data.pop("allowed_conflicts", frozenset())
    if not validated_data.get("service_type"):
        validated_data["service_type"] = default_service_type(
            organization, validated_data.get("appointment_type", Appointment.AppointmentType.PSYCHOTHERAPY)
        )
    participants = validated_data.pop("participants", [])
    remind = validated_data.pop("send_whatsapp_reminder", False)
    frequency = validated_data.pop("recurrence_frequency", None)
    interval = validated_data.pop("recurrence_interval", 1)
    weekdays = validated_data.pop("recurrence_weekdays", [])
    ends_on = validated_data.pop("recurrence_ends_on", None)
    max_occurrences = validated_data.pop("recurrence_max_occurrences", None)
    conflict_strategy = validated_data.pop(
        "recurrence_conflict_strategy",
        "error",
    )
    skipped = validated_data.pop("skipped_occurrences", None)
    package = validated_data.get("package")
    validated_data["created_by"] = actor
    validated_data["updated_by"] = actor

    therapist = _lock_booking_resources(
        therapist=validated_data["therapist"],
        patient=validated_data["patient"],
        participants=participants,
        room=validated_data.get("room"),
    )
    validated_data["therapist"] = therapist
    if package:
        package = PatientPackage.objects.select_for_update().get(
            pk=package.pk,
            organization=organization,
        )
        if not package.can_consume():
            raise ValidationError({"package": "O pacote está sem saldo, expirado ou inativo."})
        validated_data["package"] = package

    _validate_tenant_relations(
        organization=organization,
        therapist=therapist,
        patient=validated_data["patient"],
        participants=participants,
        room=validated_data.get("room"),
        package=package,
    )
    _validate_locked_conflicts(
        organization=organization,
        therapist=therapist,
        patient=validated_data["patient"],
        participants=participants,
        start=validated_data["start_time"],
        end=validated_data["end_time"],
        room=validated_data.get("room"),
        allowed=allowed,
    )

    recurrence = None
    if validated_data.get("is_recurring"):
        local_start = timezone.localtime(validated_data["start_time"])
        recurrence = AppointmentRecurrence.objects.create(
            organization=organization,
            patient=validated_data["patient"],
            therapist=validated_data["therapist"],
            frequency=frequency,
            interval=interval,
            weekdays=weekdays,
            starts_on=local_start.date(),
            ends_on=ends_on,
            max_occurrences=max_occurrences or (365 if ends_on else 12),
            start_time=local_start.time().replace(tzinfo=None),
            duration_minutes=int((validated_data["end_time"] - validated_data["start_time"]).total_seconds() // 60),
            timezone_name=str(timezone.get_current_timezone()),
            modality=validated_data.get(
                "modality",
                Appointment.Modality.IN_PERSON,
            ),
            appointment_type=validated_data.get(
                "appointment_type",
                Appointment.AppointmentType.PSYCHOTHERAPY,
            ),
            service_type=validated_data["service_type"],
            room=validated_data.get("room"),
            session_value=validated_data["session_value"],
            notes=validated_data.get("notes", ""),
            created_by=actor,
        )
        validated_data["recurrence"] = recurrence
        validated_data["origin"] = Appointment.Origin.RECURRENCE

    appointment = Appointment.objects.create(**validated_data)
    appointment.participants.set(participants)
    create_appointment_resources(
        appointment,
        send_whatsapp_reminder=remind,
        package=package,
    )
    if recurrence:
        generate_recurrence_appointments(
            recurrence,
            first_appointment=appointment,
            conflict_strategy=conflict_strategy,
            send_whatsapp_reminder=remind,
            package=package,
            skipped=skipped,
        )
    return appointment


@transaction.atomic
def update_appointment(
    *,
    actor,
    appointment: Appointment,
    validated_data: dict,
) -> Appointment:
    appointment = Appointment.objects.select_for_update().get(
        pk=appointment.pk,
        organization=appointment.organization,
    )
    validated_data.pop("organization", None)
    allowed = validated_data.pop("allowed_conflicts", frozenset())
    participants = validated_data.pop("participants", None)
    effective_participants = participants if participants is not None else list(appointment.participants.all())
    patient = validated_data.get("patient", appointment.patient)
    room = validated_data.get("room", appointment.room)
    therapist = _lock_booking_resources(
        therapist=validated_data.get("therapist", appointment.therapist),
        patient=patient,
        participants=effective_participants,
        room=room,
    )
    validated_data["therapist"] = therapist
    validated_data.pop("updated_by", None)

    package = validated_data.get("package", appointment.package)
    _validate_tenant_relations(
        organization=appointment.organization,
        therapist=therapist,
        patient=patient,
        participants=effective_participants,
        room=room,
        package=package,
    )
    _validate_locked_conflicts(
        organization=appointment.organization,
        therapist=therapist,
        patient=patient,
        participants=effective_participants,
        start=validated_data.get("start_time", appointment.start_time),
        end=validated_data.get("end_time", appointment.end_time),
        room=room,
        exclude_id=appointment.pk,
        allowed=allowed,
    )

    previous_start = appointment.start_time
    for field, value in validated_data.items():
        setattr(appointment, field, value)
    appointment.updated_by = actor
    if appointment.start_time != previous_start:
        # Horário novo pede resposta nova: a anterior era sobre o horário antigo.
        appointment.patient_response = ""
        appointment.patient_response_at = None
        appointment.patient_response_note = ""
    appointment.save()
    if appointment.start_time != previous_start:
        reschedule_pending_reminders(appointment)
    if participants is not None:
        appointment.participants.set(participants)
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
    if appointment.origin == Appointment.Origin.RESCHEDULE:
        try:
            package_session = appointment.package_session
        except PackageSession.DoesNotExist:
            package_session = None
        if package_session:
            package_session.scheduled_for = appointment.start_time
            package_session.status = PackageSession.Status.RESCHEDULED
            package_session.save(update_fields=["scheduled_for", "status", "updated_at"])
    return appointment


@transaction.atomic
def update_appointment_status(
    *,
    actor,
    appointment: Appointment,
    validated_data: dict,
) -> Appointment:
    appointment = Appointment.objects.select_for_update().get(
        pk=appointment.pk,
        organization=appointment.organization,
    )
    new_status = validated_data.get("status", appointment.status)
    cancellation_reason = validated_data.get(
        "cancellation_reason",
        appointment.cancellation_reason,
    )
    if appointment.status == Appointment.Status.CANCELLED:
        raise ValidationError({"status": "Uma consulta cancelada não pode ser reativada diretamente."})
    if appointment.status in {
        Appointment.Status.COMPLETED,
        Appointment.Status.MISSED,
    }:
        raise ValidationError({"status": "Uma sessão finalizada não pode voltar para um estado anterior."})
    if new_status == Appointment.Status.CANCELLED and not (cancellation_reason or "").strip():
        raise ValidationError({"cancellation_reason": "Informe o motivo do cancelamento."})

    appointment.status = new_status
    appointment.cancellation_reason = cancellation_reason
    appointment.updated_by = actor
    appointment.save(
        update_fields=[
            "status",
            "cancellation_reason",
            "updated_by",
            "updated_at",
        ]
    )
    sync_package_session_status(appointment)
    if new_status in {
        Appointment.Status.CANCELLED,
        Appointment.Status.COMPLETED,
        Appointment.Status.MISSED,
    }:
        cancel_pending_reminders(appointment)
    if new_status in {Appointment.Status.CONFIRMED, Appointment.Status.COMPLETED}:
        # Realizada sem passar por "confirmada" também gera a cobrança (get_or_create: não duplica).
        create_appointment_transaction(appointment=appointment)
    elif new_status == Appointment.Status.CANCELLED:
        from apps.scheduling.services.booking_public import notify_interests

        transaction.on_commit(lambda: notify_interests(appointment))
        transaction.on_commit(lambda: _auto_offer_to_waitlist(appointment))
        release_package_session(appointment)
        apply_attendance_policy_transaction(appointment=appointment, event="cancelled")
        try:
            appointment.telemedicine_room.revoke()
        except TelemedicineRoom.DoesNotExist:
            pass
    elif new_status == Appointment.Status.MISSED:
        apply_attendance_policy_transaction(appointment=appointment, event="missed")
    return appointment


def _auto_offer_to_waitlist(appointment: Appointment) -> None:
    """Depois do cancelamento gravado: oferece a vaga à lista de espera, se a clínica quiser."""

    from apps.scheduling.services.waitlist import auto_offer_cancelled_slot

    try:
        auto_offer_cancelled_slot(appointment)
    except Exception:  # a oferta nunca pode desfazer nem travar o cancelamento
        logger.warning("waitlist_auto_offer_failed", exc_info=True)


@transaction.atomic
def cancel_appointment_for_deletion(
    *,
    actor,
    appointment: Appointment,
) -> Appointment:
    appointment = Appointment.objects.select_for_update().get(
        pk=appointment.pk,
        organization=appointment.organization,
    )
    if appointment.status == Appointment.Status.COMPLETED:
        raise CompletedAppointmentDeletionError("Consultas realizadas não podem ser excluídas.")
    appointment.status = Appointment.Status.CANCELLED
    appointment.cancellation_reason = "Cancelada por exclusão administrativa."
    appointment.updated_by = actor
    appointment.save(
        update_fields=[
            "status",
            "cancellation_reason",
            "updated_by",
            "updated_at",
        ]
    )
    release_package_session(appointment)
    cancel_appointment_transaction(appointment=appointment)
    cancel_pending_reminders(appointment)
    return appointment


CANCELLABLE_STATUSES = (Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED)


@transaction.atomic
def cancel_appointment_scope(
    *,
    actor,
    appointment: Appointment,
    scope: str,
    cancellation_reason: str,
) -> list[Appointment]:
    """Cancela uma sessão ou parte da série a que ela pertence.

    ``occurrence``: só esta. ``following``: esta e as próximas da série.
    ``all``: todas as sessões ainda não realizadas da série, a partir de agora.
    Sessões realizadas ou com falta registrada nunca são alteradas.
    """

    if scope not in {"occurrence", "following", "all"}:
        raise ValidationError({"scope": "Escolha só esta, esta e as seguintes ou todas."})
    if not (cancellation_reason or "").strip():
        raise ValidationError({"cancellation_reason": "Informe o motivo do cancelamento."})

    appointment = Appointment.objects.select_for_update().get(
        pk=appointment.pk,
        organization=appointment.organization,
    )
    recurrence = appointment.recurrence
    if scope == "occurrence" or recurrence is None:
        targets = [appointment]
    else:
        series = recurrence.appointments.select_for_update().filter(
            organization=appointment.organization,
            status__in=CANCELLABLE_STATUSES,
        )
        if scope == "following":
            series = series.filter(start_time__gte=appointment.start_time)
        else:
            series = series.filter(start_time__gte=min(appointment.start_time, timezone.now()))
        targets = list(series.order_by("start_time"))
        if appointment.status in CANCELLABLE_STATUSES and appointment not in targets:
            targets.insert(0, appointment)

    cancelled: list[Appointment] = []
    for item in targets:
        if item.status not in CANCELLABLE_STATUSES:
            continue
        cancelled.append(
            update_appointment_status(
                actor=actor,
                appointment=item,
                validated_data={
                    "status": Appointment.Status.CANCELLED,
                    "cancellation_reason": cancellation_reason,
                },
            )
        )

    if recurrence is not None and scope in {"following", "all"}:
        recurrence = AppointmentRecurrence.objects.select_for_update().get(pk=recurrence.pk)
        if scope == "all":
            recurrence.status = AppointmentRecurrence.Status.ENDED
            recurrence.ends_on = timezone.localdate()
        else:
            recurrence.ends_on = timezone.localtime(appointment.start_time).date() - timedelta(days=1)
            if recurrence.ends_on < recurrence.starts_on:
                recurrence.status = AppointmentRecurrence.Status.ENDED
        recurrence.save(update_fields=["status", "ends_on", "updated_at"])
    if not cancelled:
        raise ValidationError({"status": "Nenhuma sessão em aberto para cancelar nesse escopo."})
    return cancelled
