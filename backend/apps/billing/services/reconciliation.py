"""Reconciliação de assinaturas: fim da carência e recorrências a encerrar no gateway."""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from celery.exceptions import SoftTimeLimitExceeded
from django.db import transaction
from django.db.models import QuerySet
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, Plan, Subscription
from apps.billing.services.access import SubscriptionAccessService
from apps.billing.services.gateways.base import GatewayError, GatewayValidationError, PaymentGateway
from apps.billing.services.orders import (
    gateway_paid_at,
    get_gateway,
    sync_installment_payments,
    sync_subscription_payments,
)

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
    pending: int


def _run_each(
    model: type[Subscription] | type[BillingOrder],
    selection: QuerySet[Any],
    action: Callable[[int], bool],
    operation: str,
) -> tuple[int, int]:
    """Aplica a ação a cada registro; a falha de um não impede os outros.

    Quem falha tem o ``updated_at`` renovado e vai para o fim da fila da próxima execução.
    """

    done = failed = 0
    for pk in list(selection.values_list("pk", flat=True)):
        try:
            done += action(pk)
        except SoftTimeLimitExceeded:
            model.objects.filter(pk=pk).update(updated_at=timezone.now())
            raise
        except Exception as exc:
            failed += 1
            model.objects.filter(pk=pk).update(updated_at=timezone.now())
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


def _renewal_payments(subscription: Subscription) -> QuerySet[Payment]:
    return Payment.objects.filter(
        user_id=subscription.user_id,
        gateway_subscription_id=subscription.gateway_subscription_id,
    ).exclude(gateway_payment_id=(subscription.metadata or {}).get("last_activated_payment_id", ""))


def _can_still_renew(subscription: Subscription) -> bool:
    """Só espera o webhook se ele puder ativar; senão, a cobrança continuaria para sempre."""

    return bool(subscription.gateway_subscription_id) and SubscriptionAccessService.can_activate(subscription)


def _has_unapplied_renewal(subscription: Subscription) -> bool:
    """Há uma renovação já registrada como paga que ainda não estendeu o acesso."""

    if not subscription.access_starts_at:
        return False
    latest = (
        _renewal_payments(subscription)
        .filter(status__in=PAID_STATUSES)
        .annotate(settled_at=Coalesce("paid_at", "confirmed_at"))
        .filter(settled_at__gt=subscription.access_starts_at)
        .order_by("-settled_at")
        .values_list("settled_at", flat=True)
        .first()
    )
    return latest is not None and SubscriptionAccessService.payment_covers_now(subscription, latest)


def _ensure_no_paid_renewal(gateway: PaymentGateway, subscription: Subscription) -> None:
    """Impede o cancelamento de quem já pagou o próximo período.

    Depois de cancelada, a assinatura não pode mais ser ativada pelo webhook desse pagamento.
    """

    if _has_unapplied_renewal(subscription):
        raise RenewalAwaitingActivation
    open_ids = _renewal_payments(subscription).filter(
        status__in=OPEN_PAYMENT_STATUSES, gateway_payment_id__isnull=False
    )
    for payment_id in open_ids.values_list("gateway_payment_id", flat=True):
        try:
            payload = gateway.get_payment(str(payment_id))
        except GatewayValidationError:
            continue  # A cobrança não existe mais no gateway.
        if payload.get("status") in PAID_STATUSES and SubscriptionAccessService.payment_covers_now(
            subscription, gateway_paid_at(payload)
        ):
            raise RenewalAwaitingActivation


def _expired_grace_periods() -> QuerySet[Subscription]:
    return Subscription.objects.filter(
        status=Subscription.Status.PAST_DUE,
        grace_period_ends_at__lt=timezone.now(),
    ).order_by("grace_period_ends_at", "pk")


def _due_cancellations() -> QuerySet[Subscription]:
    """Cancelamentos agendados cujo período de acesso terminou.

    A ordem por ``updated_at`` faz o rodízio: quem falha vai para o fim da fila.
    """

    return (
        Subscription.objects.annotate(period_end=Coalesce("access_ends_at", "current_period_end"))
        .filter(
            cancel_at_period_end=True,
            period_end__lt=timezone.now(),
            status__in=CANCELABLE_STATUSES,
        )
        .order_by("updated_at", "pk")
    )


def _previous_recurrences(order_public_id: str | None = None) -> QuerySet[BillingOrder]:
    """Contratações que substituíram uma recorrência ainda não encerrada.

    Não filtra pelo status da contratação: se a nova já foi cancelada, a antiga continua cobrando.
    """

    orders = BillingOrder.objects.filter(metadata__previous_subscription_cancel_pending=True)
    if order_public_id:
        orders = orders.filter(public_id=order_public_id)
    return orders.order_by("updated_at", "pk")


def _replaced_recurrence(order: BillingOrder) -> str:
    """ID da recorrência antiga; vazio se não houver ou se for a da própria contratação."""

    previous_id = str(order.metadata.get("previous_gateway_subscription_id") or "")
    return "" if previous_id == order.gateway_subscription_id else previous_id


def _suspend(pk: int) -> bool:
    updated = SubscriptionAccessService.suspend_if_grace_expired(Subscription(pk=pk))
    return updated.status == Subscription.Status.SUSPENDED


def suspend_expired_grace_periods() -> tuple[int, int]:
    return _run_each(Subscription, _expired_grace_periods(), _suspend, "suspend")


def close_due_cancellations(gateway: PaymentGateway) -> tuple[int, int]:
    """Efetiva os cancelamentos agendados vencidos.

    A linha fica travada durante a chamada ao gateway: outra execução pula a assinatura, e uma
    retomada ou um pagamento simultâneo espera o resultado em vez de se perder.
    """

    due = _due_cancellations()

    @transaction.atomic
    def cancel(pk: int) -> bool:
        subscription = due.select_for_update(skip_locked=True).filter(pk=pk).first()
        if subscription is None:
            return False
        if subscription.gateway_subscription_id:
            if _can_still_renew(subscription):
                _ensure_no_paid_renewal(gateway, subscription)
            _close_recurrence(gateway, subscription.gateway_subscription_id)
        subscription.status = Subscription.Status.CANCELED
        subscription.canceled_at = timezone.now()
        subscription.cancel_at_period_end = False
        subscription.save(update_fields=["status", "canceled_at", "cancel_at_period_end", "updated_at"])
        return True

    return _run_each(Subscription, due, cancel, "cancel")


def close_previous_recurrences(gateway: PaymentGateway, order_public_id: str | None = None) -> tuple[int, int]:
    """Encerra a recorrência antiga de quem trocou de plano ou de modalidade."""

    pending = _previous_recurrences(order_public_id)

    @transaction.atomic
    def close(pk: int) -> bool:
        order = pending.select_for_update(skip_locked=True).filter(pk=pk).first()
        if order is None:
            return False
        replaced_id = _replaced_recurrence(order)
        metadata = {**order.metadata, "previous_subscription_cancel_pending": False}
        if replaced_id:
            _close_recurrence(gateway, replaced_id)
            metadata["previous_subscription_canceled_at"] = timezone.now().isoformat()
        order.metadata = metadata
        order.save(update_fields=["metadata", "updated_at"])
        return bool(replaced_id)

    return _run_each(BillingOrder, pending, close, "close_previous")


@dataclass(frozen=True)
class PlannedAction:
    """Uma linha da listagem prévia. Só tem dados técnicos, sem dados da pessoa."""

    action: str
    subscription_id: int | None
    plan: str
    status: str
    date: datetime | None
    gateway_subscription_id: str
    reason: str


CLOSE = "ENCERRAR"
SUSPEND = "SUSPENDER"
POSTPONE = "ADIAR"


def plan_lifecycle(order_public_id: str | None = None) -> list[PlannedAction]:
    """O que ``reconcile_lifecycle`` faria agora, sem gravar nem chamar o gateway."""

    actions = [
        PlannedAction(
            SUSPEND,
            subscription.pk,
            subscription.plan.name,
            subscription.status,
            subscription.grace_period_ends_at,
            subscription.gateway_subscription_id,
            "carência encerrada",
        )
        for subscription in _expired_grace_periods().select_related("plan")
    ]
    for subscription in _due_cancellations().select_related("plan"):
        gateway_id = subscription.gateway_subscription_id
        reason = "cancelamento agendado e período encerrado"
        postponed = _can_still_renew(subscription) and _has_unapplied_renewal(subscription)
        if postponed:
            reason = "renovação paga à espera do webhook"
        elif not gateway_id:
            reason += "; sem recorrência no Asaas"
        actions.append(
            PlannedAction(
                POSTPONE if postponed else CLOSE,
                subscription.pk,
                subscription.plan.name,
                subscription.status,
                subscription.access_ends_at or subscription.current_period_end,
                gateway_id,
                reason,
            )
        )

    orders = [order for order in _previous_recurrences(order_public_id) if _replaced_recurrence(order)]
    plans = Plan.objects.in_bulk([order.metadata.get("previous_plan_id") for order in orders])
    subscriptions = Subscription.objects.in_bulk(
        [order.metadata.get("plan_change_from_subscription_id") for order in orders]
    )
    for order in orders:
        old_plan = plans.get(order.metadata.get("previous_plan_id"))
        current = subscriptions.get(order.metadata.get("plan_change_from_subscription_id"))
        actions.append(
            PlannedAction(
                CLOSE,
                current.pk if current else None,
                old_plan.name if old_plan else "",
                current.status if current else "",
                order.confirmed_at,
                _replaced_recurrence(order),
                f"recorrência substituída pela contratação {order.public_id}",
            )
        )
    return actions


def _pending_closures(order_public_id: str | None = None) -> int:
    return _due_cancellations().count() + sum(
        1 for order in _previous_recurrences(order_public_id) if _replaced_recurrence(order)
    )


def reconcile_lifecycle(
    *,
    gateway: PaymentGateway | None = None,
    order_public_id: str | None = None,
    close_recurrences: bool = True,
) -> LifecycleResult:
    """Suspende após a carência e encerra no gateway o que não deve mais ser cobrado.

    Pode ser repetida e rodar em paralelo. O que falhar continua pendente para a próxima execução.
    Com ``close_recurrences=False`` só suspende e registra quantas recorrências estão por encerrar.
    """

    # A suspensão é local e vem primeiro: não depende do gateway nem da chave dele.
    suspended, failed = suspend_expired_grace_periods()
    canceled = previous_canceled = 0
    if close_recurrences:
        try:
            client = gateway or get_gateway()
        except GatewayError as exc:
            failed += 1
            logger.error("billing_lifecycle_gateway_unavailable %s", exc.__class__.__name__)
        else:
            canceled, cancel_failures = close_due_cancellations(client)
            previous_canceled, previous_failures = close_previous_recurrences(client, order_public_id)
            failed += cancel_failures + previous_failures
    pending = _pending_closures(order_public_id)
    if not close_recurrences:
        logger.warning("billing_auto_cancel_disabled pending=%d", pending)
    return LifecycleResult(
        suspended=suspended,
        canceled=canceled,
        previous_canceled=previous_canceled,
        failed=failed,
        pending=pending,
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

    return _run_each(BillingOrder, orders.order_by("updated_at", "pk"), sync, "sync_order")
