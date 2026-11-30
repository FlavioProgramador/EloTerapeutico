"""Leituras dos repasses, sempre por organização e papel."""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Count

from apps.finances.models import PayoutClosing, PayoutRule, PayoutSettings
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, HealthInsurance, ServiceType
from apps.users.models import User

PRACTICING_ROLES = [
    OrganizationMembership.Role.OWNER,
    OrganizationMembership.Role.ADMIN,
    OrganizationMembership.Role.THERAPIST,
]


def organization_tz(organization) -> ZoneInfo:
    try:
        return ZoneInfo(organization.timezone or "America/Sao_Paulo")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("America/Sao_Paulo")


def month_bounds(*, organization, month: date) -> tuple[datetime, datetime]:
    """Início e fim do mês no fuso da clínica."""

    tz = organization_tz(organization)
    following = date(month.year + month.month // 12, month.month % 12 + 1, 1)
    return datetime.combine(month, time.min, tzinfo=tz), datetime.combine(following, time.min, tzinfo=tz)


def unclosed_sessions(*, organization, month: date, therapist=None):
    start, end = month_bounds(organization=organization, month=month)
    rows = Appointment.objects.filter(
        organization=organization,
        status=Appointment.Status.COMPLETED,
        start_time__gte=start,
        start_time__lt=end,
        payout_item__isnull=True,
    )
    if therapist is not None:
        rows = rows.filter(therapist=therapist)
    return rows.select_related("patient", "therapist", "service_type").order_by("start_time", "pk")


def is_own_only(membership) -> bool:
    """O terapeuta da equipe só enxerga o próprio repasse."""

    return membership.role == OrganizationMembership.Role.THERAPIST


def closings_for(*, organization, membership):
    if organization is None or membership is None:
        return PayoutClosing.objects.none()
    rows = PayoutClosing.objects.filter(organization=organization)
    if is_own_only(membership):
        # O rascunho ainda é da gestão: o profissional vê o que foi confirmado.
        rows = rows.filter(therapist_id=membership.user_id, status=PayoutClosing.Status.CONFIRMED)
    return rows.select_related("organization", "therapist", "expense").annotate(sessions=Count("items"))


def closing_items(closing):
    return closing.items.select_related("patient", "appointment")


def rules_for(organization):
    if organization is None:
        return PayoutRule.objects.none()
    return PayoutRule.objects.filter(organization=organization).select_related(
        "therapist", "patient", "insurance", "service_type"
    )


def payout_settings(organization) -> PayoutSettings:
    """As salvas ou os padrões em memória (não grava nada)."""

    return PayoutSettings.objects.filter(organization=organization).first() or PayoutSettings(
        organization=organization
    )


def professionals(organization):
    return User.objects.filter(
        pk__in=OrganizationMembership.objects.filter(
            organization=organization, status=OrganizationMembership.Status.ACTIVE, role__in=PRACTICING_ROLES
        ).values("user_id")
    ).order_by("full_name")


def rule_targets(organization) -> dict[str, Any]:
    """Querysets aceitos em uma regra: tudo preso à organização."""

    if organization is None:
        return {
            "therapist": User.objects.none(),
            "patient": Patient.objects.none(),
            "insurance": HealthInsurance.objects.none(),
            "service_type": ServiceType.objects.none(),
        }
    return {
        "therapist": professionals(organization),
        "patient": Patient.objects.filter(organization=organization),
        "insurance": HealthInsurance.objects.filter(organization=organization),
        "service_type": ServiceType.objects.filter(organization=organization),
    }
