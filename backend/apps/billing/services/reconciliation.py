"""Reconciliação das assinaturas com o gateway, usada pelo Celery Beat e por ``reconcile_billing``."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from celery.exceptions import SoftTimeLimitExceeded
from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.billing.models import BillingOrder, Subscription
from apps.billing.services.access import SubscriptionAccessService
from apps.billing.services.gateways.base import GatewayValidationError
from apps.billing.services.orders import get_gateway, sync_installment_payments, sync_subscription_payments

logger = logging.getLogger(__name__)

LOCK_KEY = "billing:reconcile-subscriptions"
# Acima do limite de tempo da task: se o processo morrer, a trava expira sozinha.
LOCK_TIMEOUT_SECONDS = 10 * 60


@dataclass(slots=True)
class ReconciliationResult:
    suspended: int = 0
    canceled: int = 0
    previous_canceled: int = 0
    failed: int = 0
    skipped: bool = False


def reconcile_subscriptions(*, order_public_id: str | None = None) -> ReconciliationResult:
    """Suspende carências vencidas e efetiva no gateway os cancelamentos pendentes.

    Pode ser repetida à vontade: cada item é conferido de novo antes da chamada e sai
    da fila depois de gravado. Só uma execução acontece por vez; a outra volta com
    ``skipped``. ``order_public_id`` limita apenas as recorrências anteriores.
    """

    result = ReconciliationResult()
    with _exclusive_run() as acquired:
        if not acquired:
            result.skipped = True
            return result
        # Não depende do gateway, então vem antes das chamadas externas.
        result.suspended = _each(_expired_grace_periods(), _suspend, result)
        result.canceled = _each(_batch(_due_cancellations()), _cancel_at_period_end, result)
        previous = _pending_previous_recurrences()
        if order_public_id:
            previous = previous.filter(public_id=order_public_id)
        result.previous_canceled = _each(_batch(previous), _cancel_previous_recurrence, result)
    return result


def sync_order_payments(*, order_public_id: str | None = None) -> tuple[int, int]:
    """Importa do gateway as cobranças das contratações. Devolve (sincronizadas, falhas)."""

    orders = BillingOrder.objects.select_related("plan", "plan_price", "user").filter(
        status__in=[
            BillingOrder.Status.PENDING,
            BillingOrder.Status.PARTIALLY_PAID,
            BillingOrder.Status.PAID,
            BillingOrder.Status.OVERDUE,
        ]
    )
    if order_public_id:
        orders = orders.filter(public_id=order_public_id)
    result = ReconciliationResult()
    synchronized = _each(orders.iterator(), _sync_order, result)
    return synchronized, result.failed


def _sync_order(order: BillingOrder) -> bool:
    if order.gateway_installment_id:
        sync_installment_payments(order, gateway=get_gateway())
    elif order.gateway_subscription_id:
        sync_subscription_payments(order, gateway=get_gateway())
    return True


@contextmanager
def _exclusive_run() -> Iterator[bool]:
    token = uuid.uuid4().hex
    acquired = cache.add(LOCK_KEY, token, timeout=LOCK_TIMEOUT_SECONDS)
    try:
        yield acquired
    finally:
        if acquired and cache.get(LOCK_KEY) == token:
            cache.delete(LOCK_KEY)


def _each(items: Iterable, action: Callable[..., bool], result: ReconciliationResult) -> int:
    """Aplica a ação item a item: a falha de um não impede os demais."""

    done = 0
    for item in items:
        try:
            done += action(item)
        except SoftTimeLimitExceeded:
            raise
        except Exception as exc:
            result.failed += 1
            logger.warning(
                "billing_subscription_reconciliation_failed",
                extra={
                    "operation": action.__name__.lstrip("_"),
                    "object_id": item.pk,
                    "exception_type": exc.__class__.__name__,
                },
            )
            # Vai para o fim da fila, para não ocupar o próximo lote.
            type(item).objects.filter(pk=item.pk).update(updated_at=timezone.now())
    return done


def _batch(queryset) -> list:
    size = max(int(getattr(settings, "BILLING_RECONCILIATION_BATCH_SIZE", 50)), 1)
    return list(queryset.order_by("updated_at", "pk")[:size])


def _expired_grace_periods():
    return Subscription.objects.filter(
        status=Subscription.Status.PAST_DUE, grace_period_ends_at__lt=timezone.now()
    ).iterator()


def _suspend(subscription: Subscription) -> bool:
    updated = SubscriptionAccessService.suspend_if_grace_expired(subscription)
    return updated.status == Subscription.Status.SUSPENDED


def _due_cancellations():
    """Cancelamentos agendados cujo período acabou e que ainda não chegaram ao gateway.

    Suspensa e expirada entram: o acesso já terminou, mas a recorrência segue cobrando.
    ``cancel_at_period_end`` só é desligado quando o cancelamento é efetivado.
    """

    now = timezone.now()
    return Subscription.objects.filter(
        Q(access_ends_at__lt=now) | Q(access_ends_at__isnull=True, current_period_end__lt=now),
        cancel_at_period_end=True,
        status__in=[
            Subscription.Status.ACTIVE,
            Subscription.Status.PAST_DUE,
            Subscription.Status.SUSPENDED,
            Subscription.Status.EXPIRED,
        ],
    )


def _cancel_at_period_end(subscription: Subscription) -> bool:
    # O lote pode ter envelhecido: a pessoa pode ter retomado a renovação.
    current = _due_cancellations().filter(pk=subscription.pk).first()
    if current is None:
        return False
    gateway_id = current.gateway_subscription_id
    if gateway_id:
        _end_recurrence(gateway_id)

    with transaction.atomic():
        locked = Subscription.objects.select_for_update().get(pk=current.pk)
        if locked.gateway_subscription_id != gateway_id:
            # Um plano novo foi pago durante a chamada; só a recorrência antiga acabou.
            return True
        now = timezone.now()
        ends_at = locked.access_ends_at or locked.current_period_end
        if ends_at and ends_at > now:
            # A renovação foi paga durante a chamada: vale até o fim e não renova mais.
            locked.cancel_at_period_end = True
        else:
            locked.status = Subscription.Status.CANCELED
            locked.canceled_at = locked.canceled_at or now
            locked.cancel_at_period_end = False
        locked.save(update_fields=["status", "canceled_at", "cancel_at_period_end", "updated_at"])
    return True


def _pending_previous_recurrences():
    return BillingOrder.objects.filter(metadata__previous_subscription_cancel_pending=True)


def _cancel_previous_recurrence(order: BillingOrder) -> bool:
    current = _pending_previous_recurrences().filter(pk=order.pk).first()
    if current is None:
        return False
    previous_id = current.metadata.get("previous_gateway_subscription_id")
    if previous_id and previous_id != current.gateway_subscription_id:
        _end_recurrence(previous_id)

    with transaction.atomic():
        locked = BillingOrder.objects.select_for_update().get(pk=current.pk)
        locked.metadata = {
            **(locked.metadata or {}),
            "previous_subscription_cancel_pending": False,
            "previous_subscription_canceled_at": timezone.now().isoformat(),
        }
        locked.save(update_fields=["metadata", "updated_at"])
    return True


def _end_recurrence(gateway_subscription_id: str) -> None:
    """Remove a recorrência no gateway; se ela já não existe mais lá, está feito."""

    gateway = get_gateway()
    try:
        gateway.cancel_subscription(gateway_subscription_id)
    except GatewayValidationError:
        # Uma rodada anterior pode ter removido no gateway e caído antes de gravar aqui.
        if gateway.get_subscription(gateway_subscription_id).get("deleted") is not True:
            raise
