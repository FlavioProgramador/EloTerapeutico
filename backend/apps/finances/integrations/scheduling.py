"""Fronteira entre o domínio financeiro e scheduling."""

from __future__ import annotations

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited
from apps.scheduling.models import Appointment, PatientPackage


def _within_finances_scope(queryset, *, actor, organization, membership):
    """Recorta as sessões ao que a pessoa alcança no financeiro da clínica."""

    if organization is None:
        return queryset.filter(therapist=actor) if actor.is_therapist else queryset.none()
    if membership is None:
        membership = OrganizationMembership.objects.filter(
            user=actor,
            organization=organization,
            status=OrganizationMembership.Status.ACTIVE,
        ).first()
    if membership is None:
        return queryset.none()
    queryset = queryset.filter(organization=organization)
    if is_limited(membership, "finances"):
        return queryset.filter(therapist=actor)
    return queryset


def eligible_appointments_for_charge(
    *,
    actor,
    appointment_ids,
    organization=None,
    membership=None,
    for_update: bool = False,
):
    queryset = Appointment.objects.filter(
        id__in=appointment_ids,
        status__in=[Appointment.Status.CONFIRMED, Appointment.Status.COMPLETED],
    ).select_related("organization", "patient", "therapist").order_by("id")
    queryset = _within_finances_scope(
        queryset, actor=actor, organization=organization, membership=membership
    )
    return queryset.select_for_update() if for_update else queryset


def unbilled_appointments_for(*, actor, organization=None, membership=None):
    if not actor or actor.is_anonymous:
        return Appointment.objects.none()
    # Mesmos status aceitos por ``eligible_appointments_for_charge``: sessões
    # confirmadas e, principalmente, as já realizadas.
    queryset = (
        Appointment.objects.filter(
            status__in=[Appointment.Status.CONFIRMED, Appointment.Status.COMPLETED]
        )
        .exclude(financial_transactions__isnull=False)
        .select_related("organization", "patient", "therapist")
        .order_by("-start_time")
    )
    return _within_finances_scope(
        queryset, actor=actor, organization=organization, membership=membership
    )


def confirm_appointment_after_payment(*, appointment_id: int | None) -> None:
    if not appointment_id:
        return
    Appointment.objects.filter(
        pk=appointment_id,
        status=Appointment.Status.SCHEDULED,
    ).update(status=Appointment.Status.CONFIRMED)


def package_financial_payload(*, package: PatientPackage) -> dict:
    return {
        "organization": package.organization,
        "therapist": package.therapist,
        "patient": package.patient,
        "amount": package.total_value,
        "due_date": package.valid_from,
        "description": f"Pacote {package.name}",
    }


__all__ = [
    "confirm_appointment_after_payment",
    "eligible_appointments_for_charge",
    "package_financial_payload",
    "unbilled_appointments_for",
]
