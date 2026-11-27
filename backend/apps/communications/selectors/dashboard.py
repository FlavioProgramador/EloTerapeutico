from __future__ import annotations

from datetime import timedelta

from django.db.models import Count
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.communications.models import Communication, CommunicationChannelConfig

STALLED_AFTER_MINUTES = 10


def delivery_health(*, user, organization=None) -> dict:
    """Diagnóstico de entrega: fila sem processador e e-mail que não sai."""

    from apps.communications.integrations.providers.email import platform_email_is_simulated

    cutoff = timezone.now() - timedelta(minutes=STALLED_AFTER_MINUTES)
    base = Communication.objects.all()
    base = base.filter(organization=organization) if organization is not None else base.filter(owner=user)
    waiting = base.filter(status=Communication.Status.QUEUED, created_at__lte=cutoff).exclude(
        scheduled_at__gt=cutoff
    ).exclude(next_retry_at__gt=cutoff)
    oldest = waiting.order_by("created_at").values_list("created_at", flat=True).first()
    channels = CommunicationChannelConfig.objects.filter(channel=Communication.Channel.EMAIL, is_active=True)
    channels = channels.filter(organization=organization) if organization is not None else channels.filter(owner=user)
    uses_platform_email = not channels.exclude(provider="django_email").exists()
    return {
        "queue_stalled": oldest is not None,
        "queued_waiting": waiting.count(),
        "oldest_queued_minutes": int((timezone.now() - oldest).total_seconds() // 60) if oldest else None,
        "email_simulated": uses_platform_email and platform_email_is_simulated(),
    }


def communication_dashboard(user, start_date=None, end_date=None, *, organization=None):
    end = end_date or timezone.now()
    start = start_date or end - timedelta(days=30)
    queryset = Communication.objects.filter(
        created_at__gte=start,
        created_at__lte=end,
    )
    if organization is not None:
        queryset = queryset.filter(organization=organization)
    else:
        queryset = queryset.filter(owner=user)
    total = queryset.count()
    sent_like = queryset.filter(
        status__in=[
            Communication.Status.SENT,
            Communication.Status.DELIVERED,
            Communication.Status.READ,
            Communication.Status.RESPONDED,
        ]
    ).count()
    by_channel = list(
        queryset.values("channel").annotate(total=Count("id")).order_by("channel")
    )
    by_status = list(
        queryset.values("status").annotate(total=Count("id")).order_by("status")
    )
    daily = list(
        queryset.annotate(day=TruncDate("created_at"))
        .values("day")
        .annotate(total=Count("id"))
        .order_by("day")
    )
    return {
        "delivery": delivery_health(user=user, organization=organization),
        "period": {"start": start, "end": end},
        "metrics": {
            "total": total,
            "scheduled": queryset.filter(
                status=Communication.Status.SCHEDULED
            ).count(),
            "delivered": queryset.filter(
                status__in=[
                    Communication.Status.DELIVERED,
                    Communication.Status.READ,
                    Communication.Status.RESPONDED,
                ]
            ).count(),
            "failed": queryset.filter(status=Communication.Status.FAILED).count(),
            "appointment_confirmations": queryset.filter(
                category=Communication.Category.APPOINTMENT_CONFIRMATION,
                status__in=[
                    Communication.Status.DELIVERED,
                    Communication.Status.READ,
                    Communication.Status.RESPONDED,
                ],
            ).count(),
            "success_rate": round((sent_like / total) * 100, 2) if total else 0,
        },
        "by_channel": by_channel,
        "by_status": by_status,
        "daily": daily,
    }
