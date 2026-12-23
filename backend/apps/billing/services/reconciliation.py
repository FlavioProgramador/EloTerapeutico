"""Reconciliação de assinaturas: fim da carência e recorrências a encerrar no gateway."""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable
from dataclasses import dataclass

from celery.exceptions import SoftTimeLimitExceeded
from django.db import transaction
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, Subscription
from apps.billing.services.access import SubscriptionAccessService
from apps.billing.services.gateways.base import GatewayError, GatewayValidationError, PaymentGateway
from apps.billing.services.orders import get_gateway, sync_installment_payments, sync_subscription_payments

logger = logging.getLogger(__name__)

SYNCABLE_ORDER_STATUSES = [
    BillingOrder.Status.PENDING,
    BillingOrder.Status.PARTIALLY_PAID,
    BillingOrder.Status.PAID,
    BillingOrder.Status.OVERDUE,
]
# SUSPENDED: quem cancelou e ficou em atraso também precisa parar de ser cobrado.
# EXPIRED: um acesso depois do fim do período expira a assinatura antes de o gateway ser avisado.
CANCELABLE_STATUSES = [
    Subscription.Status.ACTIVE,
    Subscription.Status.PAST_DUE,
    Subscription.Status.SUSPENDED,
    Subscription.Status.EXPIRED,
]


PAID_STATUSES = [Payment.Status.CONFIRMED, Payment.Status.RECEIVED]
OPEN_PAYMENT_STATUSES = [
    Payment.Status.PENDING,
    Payment.Status.AUTHORIZED,
    Payment.Status.OVERDUE,
    Payment.Status.AWAITING_RISK_ANALYSIS,
]


class RenewalAwaitingActivation(Exception):
    """A renovação foi paga, mas o webhook ainda não estendeu o acesso."""


@dataclass(frozen=True)
class LifecycleResult:
    suspended: int
    canceled: int
    previous_canceled: int
    failed: int


def _run_each(ids: Iterable[int], action: Callable[[int], bool], operation: str) -> tuple[int, int]:
    """Aplica a ação a cada registro; a falha de um não impede os outros."""

    done = failed = 0
    for pk in ids:
        try:
            done += action(pk)
        except SoftTimeLimitExceeded:
            raise
        except Exception as exc:
            failed += 1
            logger.warning(
                "billing_lifecycle_failed",
                extra={"operation": operation, "record_id": pk, "exception_type": exc.__class__.__name__},
            )
    return done, failed


def _close_recurrence(gateway: PaymentGateway, gateway_subscription_id: str) -> None:
    """Encerra a recorrência; só retorna se o gateway confirmar que ela não existe mais."""

    try:
        response = gateway.cancel_subscription(gateway_subscription_id)
    except GatewayValidationError:
        # Uma tentativa anterior pode ter removido a assinatura sem que a resposta chegasse aqui.
        if gateway.get_subscription(gateway_subscription_id).get("deleted") is True:
            return
        raise
    if response.get("deleted") is False:
        raise GatewayError("O gateway não confirmou a remoção da assinatura.")


def _ensure_no_paid_renewal(gateway: PaymentGateway, subscription: Subscription) -> None:
    """Impede o cancelamento de quem já pagou o próximo período.

    Depois de cancelada, a assinatura não pode mais ser ativada pelo webhook desse pagamento.
    """

    payments = Payment.objects.filter(
        user_id=subscription.user_id,
        gateway_subscription_id=subscription.gateway_subscription_id,
    ).exclude(gateway_payment_id=(subscription.metadata or {}).get("last_activated_payment_id", ""))
    if subscription.access_starts_at and (
        payments.filter(status__in=PAID_STATUSES)
        .annotate(settled_at=Coalesce("paid_at", "confirmed_at"))
        .filter(settled_at__gt=subscription.access_starts_at)
        .exists()
    ):
        raise RenewalAwaitingActivation

    open_ids = payments.filter(status__in=OPEN_PAYMENT_STATUSES, gateway_payment_id__isnull=False)
    for payment_id in open_ids.values_list("gateway_payment_id", flat=True):
        try:
            status = gateway.get_payment(str(payment_id)).get("status")
        except GatewayValidationError:
            continue  # A cobrança não existe mais no gateway.
        if status in PAID_STATUSES:
            raise RenewalAwaitingActivation


def _suspend(pk: int) -> bool:
    updated = SubscriptionAccessService.suspend_if_grace_expired(Subscription(pk=pk))
    return updated.status == Subscription.Status.SUSPENDED


def suspend_expired_grace_periods() -> tuple[int, int]:
    ids = list(
        Subscription.objects.filter(
            status=Subscription.Status.PAST_DUE,
            grace_period_ends_at__lt=timezone.now(),
        )
        .order_by("grace_period_ends_at", "pk")
        .values_list("pk", flat=True)
    )
    return _run_each(ids, _suspend, "suspend")


def close_due_cancellations(gateway: PaymentGateway) -> tuple[int, int]:
    """Efetiva os cancelamentos agendados cujo período de acesso terminou.

    A linha fica travada durante a chamada ao gateway: outra execução pula a assinatura, e uma
    retomada ou um pagamento simultâneo espera o resultado em vez de se perder.
    """

    due = Subscription.objects.annotate(
        period_end=Coalesce("access_ends_at", "current_period_end"),
    ).filter(
        cancel_at_period_end=True,
        period_end__lt=timezone.now(),
        status__in=CANCELABLE_STATUSES,
    )

    @transaction.atomic
    def cancel(pk: int) -> bool:
        subscription = due.select_for_update(skip_locked=True).filter(pk=pk).first()
        if subscription is None:
            return False
        if subscription.gateway_subscription_id:
            _ensure_no_paid_renewal(gateway, subscription)
            _close_recurrence(gateway, subscription.gateway_subscription_id)
        subscription.status = Subscription.Status.CANCELED
        subscription.canceled_at = timezone.now()
        subscription.cancel_at_period_end = False
        subscription.save(update_fields=["status", "canceled_at", "cancel_at_period_end", "updated_at"])
        return True

    ids = list(due.order_by("period_end", "pk").values_list("pk", flat=True))
    return _run_each(ids, cancel, "cancel")


def close_previous_recurrences(gateway: PaymentGateway, order_public_id: str | None = None) -> tuple[int, int]:
    """Encerra a recorrência antiga de quem trocou de plano.

    Não filtra pelo status da contratação: se a nova já foi cancelada, a antiga continua cobrando.
    """

    pending = BillingOrder.objects.filter(metadata__previous_subscription_cancel_pending=True)
    if order_public_id:
        pending = pending.filter(public_id=order_public_id)

    @transaction.atomic
    def close(pk: int) -> bool:
        order = pending.select_for_update(skip_locked=True).filter(pk=pk).first()
        if order is None:
            return False
        metadata = dict(order.metadata)
        previous_id = metadata.get("previous_gateway_subscription_id")
        if not previous_id:
            return False
        if previous_id != order.gateway_subscription_id:
            _close_recurrence(gateway, previous_id)
        metadata["previous_subscription_cancel_pending"] = False
        metadata["previous_subscription_canceled_at"] = timezone.now().isoformat()
        order.metadata = metadata
        order.save(update_fields=["metadata", "updated_at"])
        return True

    ids = list(pending.order_by("updated_at", "pk").values_list("pk", flat=True))
    return _run_each(ids, close, "close_previous")


def reconcile_lifecycle(*, gateway: PaymentGateway | None = None, order_public_id: str | None = None) -> LifecycleResult:
    """Suspende após a carência e encerra no gateway o que não deve mais ser cobrado.

    Pode ser repetida e rodar em paralelo. O que falhar continua pendente para a próxima execução.
    """

    gateway = gateway or get_gateway()
    # A suspensão é local e vem primeiro para não depender da disponibilidade do gateway.
    suspended, suspend_failures = suspend_expired_grace_periods()
    canceled, cancel_failures = close_due_cancellations(gateway)
    previous_canceled, previous_failures = close_previous_recurrences(gateway, order_public_id)
    return LifecycleResult(
        suspended=suspended,
        canceled=canceled,
        previous_canceled=previous_canceled,
        failed=suspend_failures + cancel_failures + previous_failures,
    )


def sync_orders(*, gateway: PaymentGateway | None = None, order_public_id: str | None = None) -> tuple[int, int]:
    """Importa e atualiza as cobranças de cada contratação, com uma consulta ao gateway por contrato."""

    client = gateway or get_gateway()
    orders = BillingOrder.objects.filter(status__in=SYNCABLE_ORDER_STATUSES)
    if order_public_id:
        orders = orders.filter(public_id=order_public_id)

    def sync(pk: int) -> bool:
        order = BillingOrder.objects.select_related("plan", "plan_price", "user").get(pk=pk)
        if order.gateway_installment_id:
            sync_installment_payments(order, gateway=client)
        elif order.gateway_subscription_id:
            sync_subscription_payments(order, gateway=client)
        return True

    return _run_each(list(orders.values_list("pk", flat=True)), sync, "sync_order")
