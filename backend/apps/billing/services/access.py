import logging
from datetime import datetime, timedelta

from dateutil.relativedelta import relativedelta
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, PlanPrice, Subscription

logger = logging.getLogger(__name__)


class SubscriptionAccessService:
    ACTIVATABLE = {
        Subscription.Status.TRIALING,
        Subscription.Status.PENDING,
        Subscription.Status.ACTIVE,
        Subscription.Status.PAST_DUE,
        Subscription.Status.SUSPENDED,
    }

    @staticmethod
    def is_current_order(subscription: Subscription, order: BillingOrder | None) -> bool:
        """No teste gratuito não há contratação vigente: a que está em checkout só vale depois de paga."""

        if order is None or subscription.billing_order_id == order.pk:
            return True
        return bool(
            subscription.billing_order_id is None
            and order.gateway_subscription_id
            and order.gateway_subscription_id == subscription.gateway_subscription_id
        )

    @classmethod
    def _was_replaced(cls, subscription: Subscription, order: BillingOrder | None) -> bool:
        """A contratação do pagamento é anterior à atual: a pessoa já trocou de plano depois dela."""

        if order is None or cls.is_current_order(subscription, order):
            return False
        current = subscription.billing_order
        return current is not None and order.created_at < current.created_at

    @classmethod
    def can_activate(cls, subscription: Subscription) -> bool:
        """Expirada só volta se a pessoa não tiver outra assinatura em uso; cancelada nunca volta."""

        if subscription.status in cls.ACTIVATABLE:
            return True
        return (
            subscription.status == Subscription.Status.EXPIRED
            and not Subscription.objects.filter(user_id=subscription.user_id, status__in=cls.ACTIVATABLE).exists()
        )

    @classmethod
    def payment_covers_now(cls, subscription: Subscription, paid_at: datetime | None) -> bool:
        """Falso para a assinatura expirada cujo período pago também já terminou."""

        if subscription.status != Subscription.Status.EXPIRED:
            return True
        order = subscription.billing_order
        interval = order.billing_interval if order else PlanPrice.BillingInterval.MONTHLY
        return cls._period_end(paid_at or timezone.now(), interval) > timezone.now()

    @staticmethod
    def grace_period() -> timedelta:
        return timedelta(days=max(int(getattr(settings, "BILLING_GRACE_PERIOD_DAYS", 5)), 0))

    @staticmethod
    def _period_end(start, billing_interval: str):
        if billing_interval == PlanPrice.BillingInterval.YEARLY:
            return start + relativedelta(years=1)
        return start + relativedelta(months=1)

    @staticmethod
    def _lock_order(order_id: int | None) -> BillingOrder | None:
        if order_id is None:
            return None
        return BillingOrder.objects.select_for_update(of=("self",)).select_related("plan").get(pk=order_id)

    @classmethod
    @transaction.atomic
    def activate_from_payment(cls, subscription: Subscription, payment: Payment) -> Subscription:
        # A contratação também é alterada aqui. Ela é travada antes da assinatura, na mesma
        # ordem do checkout, para as duas operações não se bloquearem mutuamente.
        payment_order_id = Payment.objects.values_list("billing_order_id", flat=True).get(pk=payment.pk)
        cls._lock_order(payment_order_id)
        locked_subscription = (
            Subscription.objects.select_for_update(of=("self",)).select_related("plan").get(pk=subscription.pk)
        )
        locked_payment = Payment.objects.select_for_update().get(pk=payment.pk)
        if locked_payment.user_id != locked_subscription.user_id:
            raise ValidationError("Pagamento não pertence ao usuário da assinatura.")
        order = cls._lock_order(locked_payment.billing_order_id or locked_subscription.billing_order_id)
        if cls._was_replaced(locked_subscription, order):
            # O pagamento fica registrado, mas aplicá-lo devolveria a pessoa ao plano que ela deixou.
            logger.warning("billing_payment_of_replaced_order", extra={"payment_id": locked_payment.pk})
            return locked_subscription
        if not cls.can_activate(locked_subscription):
            raise ValidationError("A assinatura não permite ativação neste estado.")

        activation_key = locked_payment.gateway_payment_id or f"local:{locked_payment.pk}"
        metadata = dict(locked_subscription.metadata or {})
        if metadata.get("last_activated_payment_id") == activation_key:
            return locked_subscription

        interval = order.billing_interval if order else PlanPrice.BillingInterval.MONTHLY
        paid_at = locked_payment.paid_at or locked_payment.confirmed_at or timezone.now()
        is_plan_change = bool(
            order
            and (order.metadata or {}).get("is_plan_change")
            and locked_subscription.billing_order_id != order.pk
        )
        was_trial = locked_subscription.status == Subscription.Status.TRIALING

        if (
            order
            and order.billing_model == PlanPrice.BillingModel.INSTALLMENT
            and locked_subscription.started_at
            and not is_plan_change
        ):
            period_start = locked_subscription.access_starts_at or locked_subscription.started_at
            period_end = locked_subscription.access_ends_at or cls._period_end(period_start, interval)
        else:
            period_start = paid_at
            period_end = cls._period_end(period_start, interval)

        if locked_subscription.status == Subscription.Status.EXPIRED and period_end <= timezone.now():
            raise ValidationError("O pagamento é de um período que já terminou.")

        previous_plan_id = locked_subscription.plan_id
        previous_order_id = locked_subscription.billing_order_id
        previous_gateway_subscription_id = locked_subscription.gateway_subscription_id
        was_suspended = locked_subscription.status == Subscription.Status.SUSPENDED

        locked_subscription.status = Subscription.Status.ACTIVE
        locked_subscription.plan = order.plan if order else locked_subscription.plan
        locked_subscription.billing_order = order or locked_subscription.billing_order
        locked_subscription.started_at = paid_at if is_plan_change else (locked_subscription.started_at or paid_at)
        locked_subscription.access_starts_at = period_start
        locked_subscription.access_ends_at = period_end
        locked_subscription.current_period_start = period_start
        locked_subscription.current_period_end = period_end
        locked_subscription.trial_ends_at = None if was_trial else locked_subscription.trial_ends_at
        locked_subscription.grace_period_ends_at = None
        locked_subscription.suspended_at = None
        locked_subscription.reactivated_at = timezone.now() if was_suspended else locked_subscription.reactivated_at
        locked_subscription.canceled_at = None
        # A renovação que ainda foi cobrada não desfaz o pedido de cancelamento; uma nova contratação, sim.
        is_new_order = order is not None and previous_order_id != order.pk
        locked_subscription.cancel_at_period_end = locked_subscription.cancel_at_period_end and not is_new_order
        # Não depende de ``is_plan_change``, gravado na criação da contratação: o que importa é o
        # pagamento ter tirado de uso uma recorrência que continuaria cobrando no gateway.
        replaces_recurrence = bool(
            order
            and is_new_order
            and previous_gateway_subscription_id
            and previous_gateway_subscription_id != order.gateway_subscription_id
        )
        if order:
            locked_subscription.gateway_customer_id = order.gateway_customer_id or locked_subscription.gateway_customer_id
            locked_subscription.gateway_subscription_id = order.gateway_subscription_id
            locked_subscription.gateway_status = locked_payment.status

        pending_checkout = dict(metadata.get("pending_checkout") or {})
        if order and pending_checkout.get("order_public_id") == str(order.public_id):
            pending_checkout.update(
                {
                    "status": "COMPLETED",
                    "completed_at": timezone.now().isoformat(),
                }
            )

        locked_subscription.metadata = {
            **metadata,
            "pending_checkout": pending_checkout or metadata.get("pending_checkout"),
            "last_activated_payment_id": activation_key,
            "last_activated_at": timezone.now().isoformat(),
            "converted_from_trial_at": (
                timezone.now().isoformat()
                if was_trial
                else metadata.get("converted_from_trial_at")
            ),
            "previous_plan_id": previous_plan_id if is_plan_change else metadata.get("previous_plan_id"),
            "previous_billing_order_id": previous_order_id if is_plan_change else metadata.get("previous_billing_order_id"),
            "previous_gateway_subscription_id": (
                previous_gateway_subscription_id
                if is_plan_change
                else metadata.get("previous_gateway_subscription_id")
            ),
        }
        locked_subscription.save()

        if locked_payment.status not in {Payment.Status.CONFIRMED, Payment.Status.RECEIVED}:
            locked_payment.status = Payment.Status.CONFIRMED
            locked_payment.paid_at = paid_at
            locked_payment.confirmed_at = locked_payment.confirmed_at or paid_at
            locked_payment.save(update_fields=["status", "paid_at", "confirmed_at", "updated_at"])

        if order:
            order.status = BillingOrder.Status.PAID if order.installment_count == 1 else BillingOrder.Status.PARTIALLY_PAID
            order.confirmed_at = order.confirmed_at or paid_at
            order_metadata = dict(order.metadata or {})
            order_metadata["access_activated_at"] = order_metadata.get("access_activated_at") or timezone.now().isoformat()
            if is_plan_change:
                order_metadata["plan_change_completed_at"] = timezone.now().isoformat()
            if is_plan_change or replaces_recurrence:
                order_metadata["previous_gateway_subscription_id"] = previous_gateway_subscription_id
                order_metadata["previous_subscription_cancel_pending"] = replaces_recurrence
            order.metadata = order_metadata
            order.save(update_fields=["status", "confirmed_at", "metadata", "updated_at"])
        return locked_subscription

    @classmethod
    @transaction.atomic
    def mark_past_due(cls, subscription: Subscription) -> Subscription:
        """Registra o atraso e, para quem já era assinante, dá a carência.

        A carência é contada uma vez por atraso: aviso repetido ou fatura nova não a
        renova nem reabre uma assinatura suspensa.
        """

        locked = Subscription.objects.select_for_update().get(pk=subscription.pk)
        if locked.status in {
            Subscription.Status.CANCELED,
            Subscription.Status.EXPIRED,
            Subscription.Status.SUSPENDED,
        }:
            return locked
        if locked.status == Subscription.Status.PAST_DUE and locked.grace_period_ends_at:
            return locked
        now = timezone.now()
        if locked.status != Subscription.Status.ACTIVE:
            # O primeiro pagamento nunca foi feito: não há acesso a manter.
            grace_ends_at = now
        elif locked.cancel_at_period_end:
            # Não vai renovar: fica só o período já pago.
            grace_ends_at = max(now, locked.access_ends_at or now)
        else:
            # O aviso pode chegar dias depois do vencimento: conta do fim do período pago.
            # Com período ainda em curso (parcela do anual), conta do aviso.
            grace_ends_at = min(now, locked.access_ends_at or now) + cls.grace_period()
        locked.status = Subscription.Status.PAST_DUE
        locked.grace_period_ends_at = grace_ends_at
        locked.save(update_fields=["status", "grace_period_ends_at", "updated_at"])
        return locked

    @classmethod
    @transaction.atomic
    def suspend_if_grace_expired(cls, subscription: Subscription) -> Subscription:
        locked = Subscription.objects.select_for_update().get(pk=subscription.pk)
        if (
            locked.status == Subscription.Status.PAST_DUE
            and locked.grace_period_ends_at
            and locked.grace_period_ends_at < timezone.now()
        ):
            locked.status = Subscription.Status.SUSPENDED
            locked.suspended_at = timezone.now()
            locked.save(update_fields=["status", "suspended_at", "updated_at"])
        return locked

    @classmethod
    @transaction.atomic
    def schedule_cancellation(cls, subscription: Subscription) -> Subscription:
        locked = Subscription.objects.select_for_update().get(pk=subscription.pk)
        if locked.status not in {Subscription.Status.ACTIVE, Subscription.Status.PAST_DUE}:
            raise ValidationError("A assinatura atual não permite cancelamento ao final do período.")
        locked.cancel_at_period_end = True
        locked.save(update_fields=["cancel_at_period_end", "updated_at"])
        return locked

    @classmethod
    @transaction.atomic
    def resume_cancellation(cls, subscription: Subscription) -> Subscription:
        locked = Subscription.objects.select_for_update().get(pk=subscription.pk)
        locked.cancel_at_period_end = False
        locked.save(update_fields=["cancel_at_period_end", "updated_at"])
        return locked
