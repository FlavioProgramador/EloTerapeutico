"""Pagamentos que chegam depois da hora: assinatura já expirada ou contratação já substituída."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.utils import timezone

from apps.billing.integrations.asaas.webhooks.payments import process_payment_event
from apps.billing.models import BillingOrder, Payment, Plan, PlanPrice, Subscription
from apps.billing.services.access import SubscriptionAccessService

pytestmark = pytest.mark.django_db

Status = Subscription.Status


@pytest.fixture
def owner():
    return get_user_model().objects.create_user(email="dona.tardia@example.test", full_name="Dona Fictícia")


def make_order(owner, name, *, metadata=None, model=PlanPrice.BillingModel.RECURRING, **fields):
    plan = Plan.objects.create(name=f"Plano {name}", slug=f"plano-{name}", price="99.90")
    price = PlanPrice.objects.create(
        plan=plan,
        name="Mensal",
        slug=f"mensal-{name}",
        total_amount="99.90",
        billing_interval=PlanPrice.BillingInterval.MONTHLY,
        billing_model=model,
    )
    return BillingOrder.objects.create(
        user=owner,
        plan=plan,
        plan_price=price,
        status=BillingOrder.Status.PAID,
        billing_model=model,
        billing_interval=price.billing_interval,
        currency="BRL",
        total_amount="99.90",
        installment_count=1,
        installment_amount_estimate="99.90",
        external_reference=f"pedido-{name}",
        idempotency_key=f"pedido-{name}",
        gateway_subscription_id=f"sub_{name}" if model == PlanPrice.BillingModel.RECURRING else "",
        gateway_installment_id=f"ins_{name}" if model == PlanPrice.BillingModel.INSTALLMENT else "",
        metadata=metadata or {},
        **fields,
    )


def subscribe(owner, order, *, period_end, **fields):
    return Subscription.objects.create(
        user=owner,
        plan=order.plan,
        billing_order=order,
        gateway_subscription_id=order.gateway_subscription_id,
        started_at=period_end - timedelta(days=30),
        access_starts_at=period_end - timedelta(days=30),
        access_ends_at=period_end,
        **{"status": Status.ACTIVE, **fields},
    )


def webhook(event, order, payment_id="pay_tardio"):
    today = timezone.localdate().isoformat()
    return process_payment_event(
        event,
        {
            "id": payment_id,
            "subscription": order.gateway_subscription_id or None,
            "installment": order.gateway_installment_id or None,
            "value": 99.9,
            "dueDate": today,
        },
    )


# ── Assinatura expirada ──────────────────────────────────────────────────────


def test_renewal_paid_after_expiration_gives_access_back(owner):
    order = make_order(owner, "mensal")
    subscription = subscribe(owner, order, period_end=timezone.now() - timedelta(days=2), status=Status.EXPIRED)

    webhook("PAYMENT_CONFIRMED", order)

    subscription.refresh_from_db()
    assert subscription.status == Status.ACTIVE
    assert subscription.access_ends_at > timezone.now() + timedelta(days=20)


def test_expired_subscription_is_not_reopened_over_a_newer_one(owner):
    old = make_order(owner, "antiga")
    expired = subscribe(owner, old, period_end=timezone.now() - timedelta(days=60), status=Status.EXPIRED)
    subscribe(owner, make_order(owner, "nova"), period_end=timezone.now() + timedelta(days=20))

    with pytest.raises(ValidationError):
        webhook("PAYMENT_CONFIRMED", old)

    expired.refresh_from_db()
    assert expired.status == Status.EXPIRED


def test_canceled_subscription_is_never_reopened(owner):
    order = make_order(owner, "cancelada")
    subscription = subscribe(owner, order, period_end=timezone.now() - timedelta(days=2), status=Status.CANCELED)

    with pytest.raises(ValidationError):
        webhook("PAYMENT_CONFIRMED", order)

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED


@pytest.mark.parametrize("status", [Status.ACTIVE, Status.EXPIRED])
def test_paid_renewal_keeps_the_requested_cancellation(owner, status):
    """Quem pediu para cancelar usa o que pagou, mas não volta a ser cobrado para sempre."""

    order = make_order(owner, "pedida")
    subscription = subscribe(
        owner, order, period_end=timezone.now() - timedelta(hours=1), status=status, cancel_at_period_end=True
    )

    webhook("PAYMENT_CONFIRMED", order)

    subscription.refresh_from_db()
    assert subscription.status == Status.ACTIVE
    assert subscription.cancel_at_period_end is True


def test_first_payment_after_the_trial_clears_an_old_cancellation(owner):
    """Contratar de novo o mesmo plano é um pedido novo: o cancelamento do teste deixa de valer."""

    order = make_order(owner, "contratada")
    subscription = Subscription.objects.create(
        user=owner, plan=order.plan, status=Status.TRIALING, cancel_at_period_end=True
    )
    order.metadata = {"plan_change_from_subscription_id": subscription.pk, "is_plan_change": False}
    order.save(update_fields=["metadata"])

    webhook("PAYMENT_CONFIRMED", order)

    subscription.refresh_from_db()
    assert subscription.status == Status.ACTIVE
    assert subscription.cancel_at_period_end is False


# ── Contratação substituída ──────────────────────────────────────────────────


@pytest.fixture(params=[PlanPrice.BillingModel.RECURRING, PlanPrice.BillingModel.INSTALLMENT])
def after_change(owner, request):
    """Pessoa que trocou de contratação duas vezes: a do meio pode receber avisos atrasados."""

    period_end = timezone.now() + timedelta(days=25)
    subscription = subscribe(owner, make_order(owner, "atual"), period_end=period_end)
    replaced = make_order(
        owner,
        "substituida",
        model=request.param,
        metadata={"plan_change_from_subscription_id": subscription.pk, "is_plan_change": True},
    )
    BillingOrder.objects.filter(pk=replaced.pk).update(created_at=timezone.now() - timedelta(days=40))
    return subscription, replaced


def test_late_payment_of_a_replaced_order_does_not_undo_the_change(after_change):
    subscription, replaced = after_change
    before = (subscription.billing_order_id, subscription.plan_id, subscription.access_ends_at)

    webhook("PAYMENT_CONFIRMED", replaced)

    subscription.refresh_from_db()
    assert (subscription.billing_order_id, subscription.plan_id, subscription.access_ends_at) == before
    assert subscription.gateway_subscription_id == "sub_atual"
    # O dinheiro entrou: a cobrança fica registrada na contratação dela.
    assert Payment.objects.get(gateway_payment_id="pay_tardio").billing_order == replaced


def test_overdue_notice_of_a_replaced_order_does_not_block_access(after_change):
    subscription, replaced = after_change

    webhook("PAYMENT_OVERDUE", replaced)

    subscription.refresh_from_db()
    assert subscription.status == Status.ACTIVE


def test_overdue_notice_of_the_current_order_still_counts(after_change):
    subscription, _ = after_change

    webhook("PAYMENT_OVERDUE", subscription.billing_order)

    subscription.refresh_from_db()
    assert subscription.status == Status.PAST_DUE


@pytest.mark.parametrize("model", [PlanPrice.BillingModel.RECURRING, PlanPrice.BillingModel.INSTALLMENT])
def test_webhook_applies_a_new_plan_change(owner, after_change, model):
    subscription, _ = after_change
    newer = make_order(
        owner,
        "proxima",
        model=model,
        metadata={"plan_change_from_subscription_id": subscription.pk, "is_plan_change": True},
    )

    webhook("PAYMENT_CONFIRMED", newer, payment_id="pay_novo")

    subscription.refresh_from_db()
    assert subscription.billing_order == newer
    assert subscription.plan == newer.plan


@pytest.mark.parametrize("event", ["PAYMENT_OVERDUE", "PAYMENT_REPROVED_BY_RISK_ANALYSIS"])
def test_abandoned_plan_change_does_not_block_the_current_plan(owner, after_change, event):
    subscription, _ = after_change
    abandoned = make_order(
        owner, "abandonada", metadata={"plan_change_from_subscription_id": subscription.pk, "is_plan_change": True}
    )

    webhook(event, abandoned)

    subscription.refresh_from_db()
    assert subscription.status == Status.ACTIVE


def test_payment_of_a_replaced_order_is_kept_even_if_the_subscription_is_canceled(after_change):
    subscription, replaced = after_change
    Subscription.objects.filter(pk=subscription.pk).update(status=Status.CANCELED)

    webhook("PAYMENT_CONFIRMED", replaced)

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert Payment.objects.get(gateway_payment_id="pay_tardio").billing_order == replaced


def test_overdue_checkout_does_not_end_a_valid_trial(owner):
    order = make_order(owner, "do-teste")
    trial = Subscription.objects.create(
        user=owner, plan=order.plan, status=Status.TRIALING, trial_ends_at=timezone.now() + timedelta(days=5)
    )
    order.metadata = {"plan_change_from_subscription_id": trial.pk, "is_plan_change": False}
    order.save(update_fields=["metadata"])

    webhook("PAYMENT_OVERDUE", order)

    trial.refresh_from_db()
    assert trial.status == Status.TRIALING
