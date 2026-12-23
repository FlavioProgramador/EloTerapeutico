"""Reconciliação de assinaturas: fim da carência e cancelamentos que precisam chegar ao Asaas."""

from datetime import timedelta
from importlib.util import find_spec, module_from_spec
from io import StringIO

import pytest
from celery.exceptions import SoftTimeLimitExceeded
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, Plan, PlanPrice, Subscription
from apps.billing.services import reconciliation
from apps.billing.services.entitlements import get_entitlement
from apps.billing.services.gateways.base import GatewayUnavailableError, GatewayValidationError
from apps.billing.services.reconciliation import reconcile_subscriptions
from apps.billing.tasks import reconcile_subscriptions as reconcile_subscriptions_task

pytestmark = pytest.mark.django_db

Status = Subscription.Status


class FakeGateway:
    """Guarda as recorrências em memória e recusa remover duas vezes, como o Asaas."""

    def __init__(self):
        self.cancel_calls = []
        self.removed = set()
        self.failures = {}
        self.on_cancel = lambda gateway_id: None

    def cancel_subscription(self, gateway_id):
        self.cancel_calls.append(gateway_id)
        self.on_cancel(gateway_id)
        if gateway_id in self.failures:
            raise self.failures[gateway_id]
        if gateway_id in self.removed:
            raise GatewayValidationError()
        self.removed.add(gateway_id)
        return {"id": gateway_id, "deleted": True}

    def get_subscription(self, gateway_id):
        return {"id": gateway_id, "deleted": gateway_id in self.removed}

    def list_subscription_payments(self, gateway_id):
        return {"data": [{"id": f"pay_{gateway_id}", "value": 49.9, "status": "PENDING"}]}


@pytest.fixture
def gateway(monkeypatch):
    fake = FakeGateway()
    monkeypatch.setattr(reconciliation, "get_gateway", lambda: fake)
    return fake


@pytest.fixture(autouse=True)
def _clean_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def plan():
    return Plan.objects.create(name="Plano", slug="plano-reconciliacao", price="49.90")


@pytest.fixture
def subscribe(plan):
    """Assinatura recorrente de uma pessoa nova, com o período já encerrado."""

    def create(gateway_id="sub_ficticia", **changes):
        number = get_user_model().objects.count()
        user = get_user_model().objects.create_user(email=f"pessoa{number}@example.test", full_name="Pessoa Fictícia")
        end = timezone.now() - timedelta(hours=1)
        fields = {
            "status": Status.ACTIVE,
            "started_at": end - timedelta(days=30),
            "access_starts_at": end - timedelta(days=30),
            "access_ends_at": end,
            "current_period_end": end,
            "gateway_subscription_id": gateway_id,
            **changes,
        }
        return Subscription.objects.create(user=user, plan=plan, **fields)

    return create


@pytest.fixture
def create_order(plan):
    def create(user, *, gateway_id="sub_nova", **metadata):
        key = f"{gateway_id}-{BillingOrder.objects.count()}"
        price = PlanPrice.objects.create(plan=plan, name="Mensal", slug=f"mensal-{key}", total_amount="49.90")
        return BillingOrder.objects.create(
            user=user,
            plan=plan,
            plan_price=price,
            status=BillingOrder.Status.PAID,
            billing_model=PlanPrice.BillingModel.RECURRING,
            billing_interval=PlanPrice.BillingInterval.MONTHLY,
            total_amount="49.90",
            installment_count=1,
            installment_amount_estimate="49.90",
            external_reference=f"pedido-{key}",
            idempotency_key=f"chave-{key}",
            gateway_subscription_id=gateway_id,
            metadata=metadata,
        )

    return create


# Cancelamento ao fim do período


@pytest.mark.parametrize("status", [Status.ACTIVE, Status.PAST_DUE, Status.SUSPENDED, Status.EXPIRED])
def test_scheduled_cancellation_reaches_the_gateway_when_the_period_ends(gateway, subscribe, status):
    subscription = subscribe(status=status, cancel_at_period_end=True)

    result = reconcile_subscriptions()

    subscription.refresh_from_db()
    assert gateway.cancel_calls == ["sub_ficticia"]
    assert (subscription.status, subscription.cancel_at_period_end) == (Status.CANCELED, False)
    assert subscription.canceled_at is not None
    assert (result.canceled, result.failed) == (1, 0)


def test_cancellation_is_sent_once_even_if_the_person_opened_the_app_first(gateway, subscribe, settings):
    settings.BILLING_REQUIRE_SUBSCRIPTION = True
    subscription = subscribe(cancel_at_period_end=True)
    get_entitlement(subscription.user)
    subscription.refresh_from_db()
    assert subscription.status == Status.EXPIRED

    reconcile_subscriptions()
    reconcile_subscriptions()

    assert gateway.cancel_calls == ["sub_ficticia"]


def test_overdue_subscription_with_scheduled_cancellation_is_canceled_not_left_suspended(gateway, subscribe):
    end = timezone.now() - timedelta(hours=1)
    subscription = subscribe(status=Status.PAST_DUE, cancel_at_period_end=True, grace_period_ends_at=end)

    reconcile_subscriptions()

    subscription.refresh_from_db()
    assert gateway.cancel_calls == ["sub_ficticia"]
    assert subscription.status == Status.CANCELED


def test_period_end_is_used_when_there_is_no_access_end(gateway, subscribe):
    subscribe(access_ends_at=None, cancel_at_period_end=True)

    reconcile_subscriptions()

    assert gateway.cancel_calls == ["sub_ficticia"]


@pytest.mark.parametrize(
    "changes",
    [
        {"cancel_at_period_end": True, "access_ends_at": timezone.now() + timedelta(days=365)},
        {"cancel_at_period_end": False},
        {"cancel_at_period_end": False, "status": Status.EXPIRED},
        {"cancel_at_period_end": False, "status": Status.CANCELED},
    ],
    ids=["período em curso", "renova sozinha", "expirada sem agendamento", "já cancelada"],
)
def test_other_subscriptions_are_left_alone(gateway, subscribe, changes):
    subscription = subscribe(**changes)

    reconcile_subscriptions()

    status = subscription.status
    subscription.refresh_from_db()
    assert gateway.cancel_calls == []
    assert subscription.status == status


def test_plan_without_recurrence_is_closed_without_calling_the_gateway(gateway, subscribe):
    subscription = subscribe(gateway_id="", cancel_at_period_end=True)

    reconcile_subscriptions()

    subscription.refresh_from_db()
    assert gateway.cancel_calls == []
    assert subscription.status == Status.CANCELED


def test_one_failure_does_not_stop_the_others_and_is_retried(gateway, subscribe):
    failing = subscribe("sub_falha", cancel_at_period_end=True)
    working = subscribe("sub_ok", cancel_at_period_end=True)
    gateway.failures["sub_falha"] = GatewayUnavailableError()

    first = reconcile_subscriptions()

    failing.refresh_from_db()
    working.refresh_from_db()
    assert (first.canceled, first.failed) == (1, 1)
    assert (failing.status, failing.cancel_at_period_end) == (Status.ACTIVE, True)
    assert working.status == Status.CANCELED

    gateway.failures.clear()
    second = reconcile_subscriptions()

    assert (second.canceled, second.failed) == (1, 0)
    assert gateway.cancel_calls.count("sub_falha") == 2
    assert gateway.cancel_calls.count("sub_ok") == 1


def test_unexpected_error_is_also_isolated(gateway, subscribe):
    subscribe("sub_falha", cancel_at_period_end=True)
    subscribe("sub_ok", cancel_at_period_end=True)
    gateway.failures["sub_falha"] = ValueError("resposta inválida")

    result = reconcile_subscriptions()

    assert (result.canceled, result.failed) == (1, 1)


def test_failures_do_not_hold_the_queue(gateway, subscribe, settings):
    settings.BILLING_RECONCILIATION_BATCH_SIZE = 1
    subscribe("sub_falha", cancel_at_period_end=True)
    subscribe("sub_ok", cancel_at_period_end=True)
    Subscription.objects.update(updated_at=timezone.now() - timedelta(days=1))
    gateway.failures["sub_falha"] = GatewayUnavailableError()

    reconcile_subscriptions()
    reconcile_subscriptions()

    assert gateway.cancel_calls == ["sub_falha", "sub_ok"]


def test_recurrence_already_removed_at_the_gateway_is_closed_locally(gateway, subscribe):
    # A rodada anterior removeu no Asaas, mas caiu antes de gravar aqui.
    subscription = subscribe(cancel_at_period_end=True)
    gateway.removed.add("sub_ficticia")

    result = reconcile_subscriptions()

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert (result.canceled, result.failed) == (1, 0)


def test_refusal_for_a_recurrence_that_still_exists_keeps_the_cancellation_pending(gateway, subscribe):
    subscription = subscribe(cancel_at_period_end=True)
    gateway.failures["sub_ficticia"] = GatewayValidationError()

    result = reconcile_subscriptions()

    subscription.refresh_from_db()
    assert subscription.cancel_at_period_end is True
    assert (result.canceled, result.failed) == (0, 1)


def test_new_plan_paid_during_the_call_is_not_canceled(gateway, subscribe):
    subscription = subscribe(cancel_at_period_end=True)

    def pay_new_plan(_gateway_id):
        Subscription.objects.filter(pk=subscription.pk).update(
            gateway_subscription_id="sub_nova",
            cancel_at_period_end=False,
            access_ends_at=timezone.now() + timedelta(days=30),
        )

    gateway.on_cancel = pay_new_plan

    reconcile_subscriptions()

    subscription.refresh_from_db()
    assert (subscription.status, subscription.cancel_at_period_end) == (Status.ACTIVE, False)


def test_period_renewed_during_the_call_is_kept_until_its_end(gateway, subscribe):
    subscription = subscribe(cancel_at_period_end=True)

    def pay_renewal(_gateway_id):
        Subscription.objects.filter(pk=subscription.pk).update(
            cancel_at_period_end=False, access_ends_at=timezone.now() + timedelta(days=30)
        )

    gateway.on_cancel = pay_renewal

    reconcile_subscriptions()

    subscription.refresh_from_db()
    assert (subscription.status, subscription.cancel_at_period_end) == (Status.ACTIVE, True)


@pytest.mark.django_db(transaction=True)
def test_gateway_is_called_outside_a_database_transaction(gateway, subscribe, create_order):
    subscription = subscribe(cancel_at_period_end=True)
    create_order(
        subscription.user,
        previous_gateway_subscription_id="sub_antiga",
        previous_subscription_cancel_pending=True,
    )
    in_transaction = []
    gateway.on_cancel = lambda _gateway_id: in_transaction.append(connection.in_atomic_block)

    reconcile_subscriptions()

    assert in_transaction == [False, False]


# Fim da carência


def test_expired_grace_period_becomes_suspended(gateway, subscribe):
    now = timezone.now()
    ended = subscribe("sub_a", status=Status.PAST_DUE, grace_period_ends_at=now - timedelta(minutes=1))
    running = subscribe("sub_b", status=Status.PAST_DUE, grace_period_ends_at=now + timedelta(days=1))

    result = reconcile_subscriptions()

    ended.refresh_from_db()
    running.refresh_from_db()
    assert (ended.status, running.status) == (Status.SUSPENDED, Status.PAST_DUE)
    assert ended.suspended_at is not None
    assert result.suspended == 1
    assert gateway.cancel_calls == []


def test_grace_period_ends_even_without_a_configured_gateway(subscribe, settings):
    settings.ASAAS_API_KEY = ""
    past_due = subscribe(
        "sub_a", status=Status.PAST_DUE, grace_period_ends_at=timezone.now() - timedelta(minutes=1)
    )
    scheduled = subscribe("sub_b", cancel_at_period_end=True)

    result = reconcile_subscriptions()

    past_due.refresh_from_db()
    scheduled.refresh_from_db()
    assert past_due.status == Status.SUSPENDED
    assert scheduled.cancel_at_period_end is True
    assert (result.suspended, result.failed) == (1, 1)


# Recorrência anterior, depois da troca de plano


def test_previous_recurrence_is_ended_once_after_a_plan_change(gateway, subscribe, create_order):
    order = create_order(
        subscribe("sub_nova", access_ends_at=timezone.now() + timedelta(days=30)).user,
        previous_gateway_subscription_id="sub_antiga",
        previous_subscription_cancel_pending=True,
        is_plan_change=True,
    )

    result = reconcile_subscriptions()
    reconcile_subscriptions()

    order.refresh_from_db()
    assert gateway.cancel_calls == ["sub_antiga"]
    assert result.previous_canceled == 1
    assert order.metadata["previous_subscription_cancel_pending"] is False
    assert order.metadata["previous_subscription_canceled_at"]
    assert order.metadata["is_plan_change"] is True


def test_previous_recurrence_stays_pending_when_the_gateway_fails(gateway, subscribe, create_order):
    user = subscribe("sub_nova", access_ends_at=timezone.now() + timedelta(days=30)).user
    failing = create_order(
        user, previous_gateway_subscription_id="sub_falha", previous_subscription_cancel_pending=True
    )
    create_order(user, previous_gateway_subscription_id="sub_ok", previous_subscription_cancel_pending=True)
    gateway.failures["sub_falha"] = GatewayUnavailableError()

    result = reconcile_subscriptions()

    failing.refresh_from_db()
    assert failing.metadata["previous_subscription_cancel_pending"] is True
    assert (result.previous_canceled, result.failed) == (1, 1)


def test_recurrence_in_use_is_never_ended_as_the_previous_one(gateway, subscribe, create_order):
    order = create_order(
        subscribe("sub_nova", access_ends_at=timezone.now() + timedelta(days=30)).user,
        gateway_id="sub_nova",
        previous_gateway_subscription_id="sub_nova",
        previous_subscription_cancel_pending=True,
    )

    reconcile_subscriptions()

    order.refresh_from_db()
    assert gateway.cancel_calls == []
    assert order.metadata["previous_subscription_cancel_pending"] is False


# Lock


def test_only_one_reconciliation_runs_at_a_time(gateway, subscribe):
    subscription = subscribe(cancel_at_period_end=True)
    nested = []
    gateway.on_cancel = lambda _gateway_id: nested.append(reconcile_subscriptions())

    result = reconcile_subscriptions()

    subscription.refresh_from_db()
    assert nested[0].skipped is True
    assert gateway.cancel_calls == ["sub_ficticia"]
    assert (result.skipped, subscription.status) == (False, Status.CANCELED)


def test_time_limit_interrupts_the_run_and_releases_the_lock(gateway, subscribe):
    subscribe(cancel_at_period_end=True)
    gateway.failures["sub_ficticia"] = SoftTimeLimitExceeded()

    with pytest.raises(SoftTimeLimitExceeded):
        reconcile_subscriptions()

    gateway.failures.clear()
    assert reconcile_subscriptions().canceled == 1


# Task, Beat e comando


def test_task_runs_the_reconciliation(gateway, subscribe):
    subscribe(cancel_at_period_end=True)

    result = reconcile_subscriptions_task.delay().get()

    assert reconcile_subscriptions_task.name == "apps.billing.tasks.reconcile_subscriptions"
    assert result == {"suspended": 0, "canceled": 1, "previous_canceled": 0, "failed": 0, "skipped": False}


def test_task_respects_the_reconciliation_switch(gateway, subscribe, settings):
    settings.BILLING_RECONCILIATION_ENABLED = False
    subscribe(cancel_at_period_end=True)

    reconcile_subscriptions_task.delay()

    assert gateway.cancel_calls == []


def _fresh_settings(name):
    spec = find_spec(f"config.settings.{name}")
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize(("minutes", "seconds"), [(None, 3600), ("15", 900)])
def test_beat_interval_comes_from_the_environment(monkeypatch, minutes, seconds):
    name = "BILLING_SUBSCRIPTION_RECONCILIATION_INTERVAL_MINUTES"
    monkeypatch.delenv(name, raising=False)
    if minutes:
        monkeypatch.setenv(name, minutes)

    entry = _fresh_settings("celery").CELERY_BEAT_SCHEDULE["billing-reconcile-subscriptions"]

    assert entry["task"] == reconcile_subscriptions_task.name
    assert entry["schedule"] == seconds


def test_reconciliation_switch_and_batch_come_from_the_environment(monkeypatch):
    monkeypatch.setenv("BILLING_RECONCILIATION_ENABLED", "False")
    monkeypatch.setenv("BILLING_RECONCILIATION_BATCH_SIZE", "7")

    base = _fresh_settings("base")

    assert (base.BILLING_RECONCILIATION_ENABLED, base.BILLING_RECONCILIATION_BATCH_SIZE) == (False, 7)


def test_command_syncs_payments_and_reconciles_subscriptions(gateway, subscribe, create_order):
    subscription = subscribe(cancel_at_period_end=True)
    create_order(subscription.user, gateway_id="sub_ficticia")
    output = StringIO()

    call_command("reconcile_billing", stdout=output)

    assert Payment.objects.filter(gateway_payment_id="pay_sub_ficticia").exists()
    assert gateway.cancel_calls == ["sub_ficticia"]
    assert "1 contratos" in output.getvalue()
    assert "1 cancelamentos efetivados" in output.getvalue()


def test_command_limits_the_order_work_to_the_requested_order(gateway, subscribe, create_order):
    user = subscribe("sub_atual", access_ends_at=timezone.now() + timedelta(days=30)).user
    pending = {"previous_subscription_cancel_pending": True}
    wanted = create_order(user, gateway_id="sub_1", previous_gateway_subscription_id="sub_antiga_1", **pending)
    create_order(user, gateway_id="sub_2", previous_gateway_subscription_id="sub_antiga_2", **pending)

    call_command("reconcile_billing", "--order", str(wanted.public_id), stdout=StringIO())

    assert list(Payment.objects.values_list("gateway_payment_id", flat=True)) == ["pay_sub_1"]
    assert gateway.cancel_calls == ["sub_antiga_1"]


def test_command_reports_payment_sync_failures_and_continues(gateway, subscribe, create_order, monkeypatch):
    subscription = subscribe(cancel_at_period_end=True)
    create_order(subscription.user, gateway_id="sub_ficticia")

    def unavailable(_gateway_id):
        raise GatewayUnavailableError()

    monkeypatch.setattr(gateway, "list_subscription_payments", unavailable)
    output = StringIO()

    call_command("reconcile_billing", stdout=output)

    assert "1 falhas" in output.getvalue()
    assert gateway.cancel_calls == ["sub_ficticia"]
