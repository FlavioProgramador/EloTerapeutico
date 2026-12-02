"""Relatório do agendamento online: visitas à página, pedidos e respostas."""

from __future__ import annotations

from typing import Any

from django.db.models import Count, Sum

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited
from apps.reports.services.periods import resolve_period
from apps.reports.services.tenant import resolve_report_organization
from apps.scheduling.models import BookingPageVisit, OnlineBookingProfile, OnlineBookingRequest
from apps.scheduling.services.booking_page import page_for

STATUS_KEYS = {
    OnlineBookingRequest.Status.CONFIRMED: "approved",
    OnlineBookingRequest.Status.PENDING: "pending",
    OnlineBookingRequest.Status.DECLINED: "rejected",
}


def _share(part: int, total: int) -> float:
    return round(part * 100 / total, 1) if total else 0


def online_scheduling_report(user, params, organization=None, table_limit=None) -> dict[str, Any]:
    del table_limit  # o relatório não tem tabela paginada
    start, end = resolve_period(params)
    organization = resolve_report_organization(user=user, organization=organization)
    membership = OrganizationMembership.objects.filter(
        organization=organization, user=user, status=OrganizationMembership.Status.ACTIVE
    ).first()

    requests = OnlineBookingRequest.objects.filter(organization=organization, created_at__date__range=(start, end))
    profiles = OnlineBookingProfile.objects.filter(organization=organization, is_enabled=True)
    if membership is None or is_limited(membership, "reports"):
        # Quem vê só os próprios números vê só os próprios pedidos.
        requests = requests.filter(therapist=user)
        profiles = profiles.filter(therapist=user)

    counts = dict(requests.values_list("status").annotate(total=Count("id")).values_list("status", "total"))
    total = sum(counts.values())
    statuses = {
        key: {"count": counts.get(status, 0), "percentage": _share(counts.get(status, 0), total)}
        for status, key in STATUS_KEYS.items()
    }
    # Tempo de resposta só de quem decidiu à mão: a confirmação automática é imediata.
    minutes = [
        (decided - created).total_seconds() / 60
        for created, decided in requests.filter(
            status__in=(OnlineBookingRequest.Status.CONFIRMED, OnlineBookingRequest.Status.DECLINED),
            decided_by__isnull=False,
            decided_at__isnull=False,
        ).values_list("created_at", "decided_at")
        if decided is not None
    ]
    visits = BookingPageVisit.objects.filter(organization=organization, day__range=(start, end)).aggregate(
        views=Sum("count"), unique=Count("id")
    )
    views, unique = visits["views"] or 0, visits["unique"] or 0
    enabled = (page_for(organization).is_enabled and profiles.exists()) or total > 0
    return {
        "period": {"start_date": start.isoformat(), "end_date": end.isoformat()},
        "enabled": enabled,
        "kpis": {
            "views": views,
            "unique_views": unique,
            "requests": total,
            "pending_requests": counts.get(OnlineBookingRequest.Status.PENDING, 0),
            # Pedidos sobre pessoas diferentes que abriram a página; limitado a 100%.
            "conversion_rate": min(_share(total, unique), 100) if unique else 0,
            "average_approval_minutes": round(sum(minutes) / len(minutes), 1) if minutes else 0,
        },
        "statuses": statuses,
    }
