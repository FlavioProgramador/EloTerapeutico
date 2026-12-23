"""Casos de uso de sessões vinculadas a pacotes."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from apps.scheduling.exceptions import CompletedPackageSessionRemovalError
from apps.scheduling.models import Appointment, PackageSession, PatientPackage


@transaction.atomic
def cancel_patient_package(*, actor, package: PatientPackage) -> PatientPackage:
    locked = PatientPackage.objects.select_for_update().get(pk=package.pk)
    locked.status = PatientPackage.Status.CANCELLED
    locked.save(update_fields=["status", "updated_at"])
    locked.appointments.select_for_update().filter(
        start_time__gte=timezone.now(),
        status__in=[Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED],
    ).update(
        status=Appointment.Status.CANCELLED,
        cancellation_reason="Pacote cancelado.",
    )
    return locked


@transaction.atomic
def remove_package_session(*, actor, package_session: PackageSession) -> PatientPackage:
    # A sessão da agenda também é alterada. Ela é travada antes, na mesma ordem de
    # ``update_appointment_status``, que depois atualiza o vínculo com o pacote.
    appointment = Appointment.objects.select_for_update().filter(pk=package_session.appointment_id).first()
    item = PackageSession.objects.select_for_update(of=("self",)).select_related("package").get(pk=package_session.pk)
    if item.status == PackageSession.Status.COMPLETED:
        raise CompletedPackageSessionRemovalError(
            "Sessões realizadas não podem ser removidas."
        )
    if appointment:
        appointment.status = Appointment.Status.CANCELLED
        appointment.cancellation_reason = "Sessão removida do pacote."
        appointment.updated_by = actor
        appointment.save(
            update_fields=[
                "status",
                "cancellation_reason",
                "updated_by",
                "updated_at",
            ]
        )
    package = item.package
    if item.consumed:
        package.release()
    item.delete()
    return package


__all__ = ["cancel_patient_package", "remove_package_session"]
