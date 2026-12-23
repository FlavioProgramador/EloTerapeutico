"""Seleciona as entregas de notificação por e-mail que já podem ser publicadas."""

from __future__ import annotations

from datetime import datetime, timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from ..models import NotificationDelivery
from .notifications import (
    category_channel_enabled,
    get_notification_preferences,
    quiet_hours_end_at,
)

Status = NotificationDelivery.Status


def _due_filter(now: datetime) -> Q:
    """Entregas à espera de publicação.

    ``next_retry_at`` preenchido indica que há uma tarefa na fila. Só depois da
    tolerância ela é dada como perdida; antes disso, publicar outra apenas
    duplicaria o trabalho do Celery.
    """

    lost_before = now - timedelta(minutes=settings.COMMUNICATIONS_PROCESSING_TIMEOUT_MINUTES)
    return (
        Q(status=Status.PENDING, next_retry_at__isnull=True, scheduled_at__lte=now)
        | Q(status=Status.PENDING, next_retry_at__lte=lost_before)
        | Q(status=Status.PROCESSING, updated_at__lte=lost_before)
    )


def _skip(delivery: NotificationDelivery, reason: str) -> None:
    delivery.status = Status.SKIPPED
    delivery.next_retry_at = None
    delivery.last_error = reason
    delivery.save(update_fields=["status", "next_retry_at", "last_error", "updated_at"])


def claim_due_notification_deliveries(*, batch_size: int | None = None) -> list[int]:
    """Reserva as entregas vencidas e devolve os ids a publicar.

    Avisos atrasados além do limite são encerrados sem envio. A preferência é
    relida porque pode ter mudado durante a espera.
    """

    now = timezone.now()
    size = batch_size or settings.COMMUNICATIONS_BATCH_SIZE
    oldest = now - timedelta(hours=settings.NOTIFICATION_EMAIL_MAX_DELAY_HOURS)
    due = NotificationDelivery.objects.filter(
        _due_filter(now),
        channel=NotificationDelivery.Channel.EMAIL,
    )
    due.filter(scheduled_at__lt=oldest).update(
        status=Status.SKIPPED,
        next_retry_at=None,
        last_error="Aviso antigo demais para envio por e-mail.",
        updated_at=now,
    )

    claimed: list[int] = []
    with transaction.atomic():
        deliveries = (
            due.select_for_update(skip_locked=True, of=("self",))
            .select_related("notification__recipient__notification_preferences")
            .order_by("scheduled_at", "pk")[:size]
        )
        for delivery in deliveries:
            notification = delivery.notification
            preference = get_notification_preferences(notification.recipient)
            if notification.expires_at and notification.expires_at <= now:
                _skip(delivery, "Notificação expirada antes do envio.")
                continue
            if not category_channel_enabled(preference, notification.category, "email"):
                _skip(delivery, "E-mail desativado nas preferências.")
                continue
            silence_end = quiet_hours_end_at(preference, now)
            delivery.status = Status.PENDING
            delivery.scheduled_at = silence_end or delivery.scheduled_at
            delivery.next_retry_at = None if silence_end else now
            delivery.save(update_fields=["status", "scheduled_at", "next_retry_at", "updated_at"])
            if not silence_end:
                claimed.append(delivery.pk)
    return claimed


def release_notification_delivery(delivery_id: int) -> None:
    """Devolve ao próximo despacho uma entrega que não chegou à fila."""

    NotificationDelivery.objects.filter(pk=delivery_id, status=Status.PENDING).update(
        next_retry_at=None,
        updated_at=timezone.now(),
    )
