"""Tasks de entrega multicanal de notificações."""

from __future__ import annotations

import logging
from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail
from django.db.models import F
from django.utils import timezone

from apps.communications.models import NotificationDelivery
from apps.communications.services.notification_dispatch import (
    claim_due_notification_deliveries,
    release_notification_delivery,
)

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    name="apps.communications.tasks.send_notification_delivery",
    acks_late=True,
    reject_on_worker_lost=True,
    max_retries=4,
    soft_time_limit=60,
    time_limit=90,
)
def send_notification_delivery(self, delivery_id: int) -> None:
    # A troca de estado é condicional e atômica: se a tarefa repetir ou rodar em
    # paralelo, só uma execução envia. Um processamento interrompido é devolvido
    # à fila pelo despacho periódico.
    claimed = (
        NotificationDelivery.objects.filter(pk=delivery_id)
        .exclude(
            status__in=[
                NotificationDelivery.Status.PROCESSING,
                NotificationDelivery.Status.SENT,
                NotificationDelivery.Status.DELIVERED,
                NotificationDelivery.Status.SKIPPED,
            ]
        )
        .update(
            status=NotificationDelivery.Status.PROCESSING,
            attempt_count=F("attempt_count") + 1,
            last_error="",
            updated_at=timezone.now(),
        )
    )
    if not claimed:
        return

    delivery = NotificationDelivery.objects.select_related(
        "notification__recipient"
    ).get(pk=delivery_id)
    notification = delivery.notification

    try:
        if delivery.channel != NotificationDelivery.Channel.EMAIL:
            delivery.status = NotificationDelivery.Status.SKIPPED
            delivery.last_error = "Canal ainda não configurado."
        elif not notification.recipient.email:
            delivery.status = NotificationDelivery.Status.SKIPPED
            delivery.last_error = "Destinatário sem e-mail cadastrado."
        else:
            sent = send_mail(
                subject=notification.title,
                message=(
                    f"{notification.message}\n\n"
                    "Acesse o Elo Terapêutico para revisar."
                ),
                from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None),
                recipient_list=[notification.recipient.email],
                fail_silently=False,
            )
            if sent != 1:
                raise RuntimeError("backend_email_not_confirmed")
            delivery.status = NotificationDelivery.Status.SENT
            delivery.sent_at = timezone.now()
            delivery.provider = "django_email"
            delivery.last_error = ""
        delivery.next_retry_at = None
        delivery.save(
            update_fields=[
                "status",
                "attempt_count",
                "provider",
                "sent_at",
                "next_retry_at",
                "last_error",
                "updated_at",
            ]
        )
    except Exception as exc:
        countdown = min(60 * (2**self.request.retries), 3600)
        final = self.request.retries >= self.max_retries
        delivery.status = (
            NotificationDelivery.Status.FAILED
            if final
            else NotificationDelivery.Status.PENDING
        )
        delivery.failed_at = timezone.now() if final else None
        delivery.next_retry_at = (
            None
            if final
            else timezone.now() + timedelta(seconds=countdown)
        )
        delivery.last_error = "Falha temporária no envio da notificação."
        delivery.save(
            update_fields=[
                "status",
                "attempt_count",
                "failed_at",
                "next_retry_at",
                "last_error",
                "updated_at",
            ]
        )
        if not final:
            raise self.retry(exc=exc, countdown=countdown)
        raise


@shared_task(
    name="apps.communications.tasks.dispatch_due_notifications",
    acks_late=True,
    ignore_result=True,
)
def dispatch_due_notifications() -> int:
    """Publica os e-mails cujo horário de silêncio terminou."""

    published = 0
    for delivery_id in claim_due_notification_deliveries():
        try:
            send_notification_delivery.apply_async(
                args=[delivery_id],
                queue="communications",
            )
            published += 1
        except Exception as exc:
            release_notification_delivery(delivery_id)
            logger.warning(
                "notification_delivery_publish_failed",
                extra={"exception_type": exc.__class__.__name__},
            )
    return published


@shared_task(
    name="apps.communications.tasks.run_scheduled_system_notifications",
    acks_late=True,
    ignore_result=True,
    soft_time_limit=240,
    time_limit=300,
)
def run_scheduled_system_notifications() -> dict[str, int]:
    """Avisos que dependem do calendário: cobranças vencidas e fim do teste.

    Roda uma vez por dia; a deduplicação das notificações torna seguro rodar de
    novo (por exemplo, depois de uma falha do worker).
    """

    from apps.communications.services.system_notifications import (
        run_scheduled_system_notifications as run,
    )

    return run()
