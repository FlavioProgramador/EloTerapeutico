"""Fim da carência e cancelamentos agendados, com a API do Asaas falsificada."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
from datetime import timedelta
from functools import partial
from io import StringIO
from unittest.mock import Mock

import httpx
import pytest
from celery.exceptions import SoftTimeLimitExceeded
from dateutil.relativedelta import relativedelta
from django.conf import settings as django_settings
from django.core.management import call_command
from django.db import connection
from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, Plan, PlanPrice, Subscription
from apps.billing.services.access import SubscriptionAccessService
from apps.billing.services.checkout import create_checkout_order
from apps.billing.services.entitlements import get_entitlement
from apps.billing.tasks import reconcile_subscription_lifecycle
from apps.users.models import User

pytestmark = pytest.mark.django_db

Status = Subscription.Status


class FakeAsaas:
    """Assinaturas no Asaas, falsificadas na camada HTTP; o cliente é o de produção."""

    def __init__(self):
        self.deleted: set[str] = set()
        self.failures: dict[str, int | Exception] = {}
        self.deletes: list[str] = []
        self.payments: dict[str, str] = {}
        self.payment_dates: dict[str, str] = {}
        self.on_delete = None

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if "/payments/" in request.url.path:
            payment_id = request.url.path.rsplit("/", 1)[1]
            if payment_id not in self.payments:
                return httpx.Response(404, json={})
            data = {"id": payment_id, "status": self.payments[payment_id]}
            return httpx.Response(200, json={**data, "paymentDate": self.payment_dates.get(payment_id)})
        parts = request.url.path.split("/subscriptions/")[1].split("/")
        gateway_id = parts[0]
        if len(parts) > 1:
            return httpx.Response(200, json={"data": []})
        if request.method == "GET":
            return httpx.Response(200, json={"id": gateway_id, "deleted": gateway_id in self.deleted})
        assert request.method == "DELETE"
        self.deletes.append(gateway_id)
        if self.on_delete:
            self.on_delete()
        failure = self.failures.get(gateway_id)
        if isinstance(failure, Exception):
            raise failure
        if failure:
            return httpx.Response(failure, json={"errors": [{"description": "detalhe interno"}]})
        if gateway_id in self.deleted:
            return httpx.Response(404, json={})
        self.deleted.add(gateway_id)
        return httpx.Response(200, json={"id": gateway_id, "deleted": True})


@pytest.fixture(autouse=True)
def asaas(monkeypatch, settings):
    settings.ASAAS_API_KEY = "chave-ficticia"
    settings.BILLING_AUTO_CANCEL_ENABLED = True
    fake = FakeAsaas()
    monkeypatch.setattr(httpx, "Client", partial(httpx.Client, transport=httpx.MockTransport(fake)))
    monkeypatch.setattr("apps.billing.integrations.asaas.client.time.sleep", lambda _seconds: None)
    return fake


@pytest.fixture
def plan():
    return Plan.objects.create(name="Plano fictício", slug="plano-reconciliacao", price="99.90")


def make_subscription(plan, name, **fields):
    user = User.objects.create_user(email=f"{name}@example.test", full_name="Pessoa Fictícia")
    defaults = {"status": Status.ACTIVE, "gateway_subscription_id": f"sub_{name}"}
    return Subscription.objects.create(user=user, plan=plan, **{**defaults, **fields})


def scheduled_cancellation(plan, name="cancelada", *, ended=True, **fields):
    delta = timedelta(minutes=-1) if ended else timedelta(days=3)
    fields.setdefault("access_ends_at", timezone.now() + delta)
    return make_subscription(plan, name, cancel_at_period_end=True, **fields)


def make_plan_change(subscription, previous_id, status=BillingOrder.Status.PAID):
    price = PlanPrice.objects.create(
        plan=subscription.plan,
        name="Mensal",
        slug="mensal-reconciliacao",
        total_amount="99.90",
        billing_interval=PlanPrice.BillingInterval.MONTHLY,
        billing_model=PlanPrice.BillingModel.RECURRING,
    )
    return BillingOrder.objects.create(
        user=subscription.user,
        plan=subscription.plan,
        plan_price=price,
        status=status,
        billing_model=price.billing_model,
        billing_interval=price.billing_interval,
        currency="BRL",
        total_amount=price.total_amount,
        installment_count=1,
        installment_amount_estimate=price.total_amount,
        external_reference="pedido-reconciliacao",
        idempotency_key="pedido-reconciliacao",
        gateway_subscription_id=subscription.gateway_subscription_id,
        metadata={
            "previous_gateway_subscription_id": previous_id,
            "previous_subscription_cancel_pending": True,
            "plan_change_from_subscription_id": subscription.pk,
            "previous_plan_id": subscription.plan_id,
        },
    )


def run():
    return reconcile_subscription_lifecycle.apply().get()


def test_due_cancellation_is_done_only_once(asaas, plan):
    subscription = scheduled_cancellation(plan)

    assert run()["canceled"] == 1
    assert run()["canceled"] == 0

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert subscription.canceled_at is not None
    assert subscription.cancel_at_period_end is False
    assert asaas.deletes == ["sub_cancelada"]


def test_cancellation_before_period_end_is_untouched(asaas, plan):
    subscription = scheduled_cancellation(plan, ended=False)

    run()

    subscription.refresh_from_db()
    assert subscription.status == Status.ACTIVE
    assert subscription.cancel_at_period_end is True
    assert asaas.deletes == []


def test_ended_period_without_cancellation_request_is_untouched(asaas, plan):
    subscription = make_subscription(plan, "renova", access_ends_at=timezone.now() - timedelta(days=1))

    run()

    subscription.refresh_from_db()
    assert subscription.status == Status.ACTIVE
    assert asaas.deletes == []


def test_cancellation_without_recurrence_is_only_local(asaas, plan):
    subscription = scheduled_cancellation(plan, gateway_subscription_id="")

    assert run()["canceled"] == 1

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert asaas.deletes == []


@pytest.mark.parametrize("failure", [401, 404, 500, httpx.ConnectTimeout("tempo esgotado"), ValueError("inesperado")])
def test_gateway_failure_is_isolated_and_retried(asaas, plan, failure):
    failing = scheduled_cancellation(plan, "falha")
    healthy = scheduled_cancellation(plan, "saudavel")
    asaas.failures["sub_falha"] = failure

    result = run()

    assert (result["canceled"], result["failed"]) == (1, 1)
    failing.refresh_from_db()
    healthy.refresh_from_db()
    assert (failing.status, failing.cancel_at_period_end) == (Status.ACTIVE, True)
    assert failing.canceled_at is None
    assert healthy.status == Status.CANCELED

    asaas.failures.clear()
    assert run()["canceled"] == 1
    failing.refresh_from_db()
    assert failing.status == Status.CANCELED
    assert asaas.deletes == ["sub_falha", "sub_saudavel", "sub_falha"]


def test_already_removed_in_asaas_is_closed_locally(asaas, plan):
    """O Asaas removeu, mas a resposta se perdeu antes de gravar o cancelamento."""

    subscription = scheduled_cancellation(plan)
    asaas.deleted.add("sub_cancelada")

    assert run()["canceled"] == 1

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED


def make_renewal(subscription, **fields):
    defaults = {"status": Payment.Status.PENDING, "gateway_payment_id": "pay_renovacao"}
    return Payment.objects.create(
        user=subscription.user,
        subscription=subscription,
        amount="99.90",
        gateway_subscription_id=subscription.gateway_subscription_id,
        **{**defaults, **fields},
    )


@pytest.mark.parametrize("already_synced", [False, True], ids=["só no Asaas", "já sincronizada"])
def test_paid_renewal_waiting_for_the_webhook_is_not_canceled(asaas, plan, already_synced):
    """O pagamento chegou ao Asaas, mas o webhook ainda não renovou o acesso."""

    now = timezone.now()
    subscription = scheduled_cancellation(plan, access_starts_at=now - timedelta(days=30))
    paid = {"status": Payment.Status.CONFIRMED, "paid_at": now} if already_synced else {}
    renewal = make_renewal(subscription, **paid)
    asaas.payments["pay_renovacao"] = "CONFIRMED"

    result = run()

    assert (result["canceled"], result["failed"], asaas.deletes) == (0, 1, [])

    renewed = SubscriptionAccessService.activate_from_payment(subscription, renewal)
    assert renewed.status == Status.ACTIVE
    assert renewed.access_ends_at > now
    assert run()["failed"] == 0
    assert asaas.deletes == []


def test_expired_subscription_does_not_wait_for_a_renewal_that_cannot_be_applied(asaas, plan):
    """Com outra assinatura em uso, a expirada não volta: esperar o webhook manteria a cobrança para sempre."""

    now = timezone.now()
    subscription = scheduled_cancellation(plan, status=Status.EXPIRED, access_starts_at=now - timedelta(days=30))
    Subscription.objects.create(user=subscription.user, plan=plan, status=Status.ACTIVE)
    make_renewal(subscription, status=Payment.Status.CONFIRMED, paid_at=now)
    output = StringIO()
    call_command("reconcile_billing", "--dry-run", stdout=output)
    assert "1 a encerrar, 0 a suspender, 0 adiadas" in output.getvalue()

    assert run()["canceled"] == 1
    assert asaas.deletes == ["sub_cancelada"]


@pytest.mark.parametrize("already_synced", [False, True], ids=["só no Asaas", "já sincronizada"])
def test_expired_subscription_does_not_wait_for_a_period_that_is_over(asaas, plan, already_synced):
    """O período pago também já terminou: o pagamento não reativa, e a cobrança precisa parar."""

    now = timezone.now()
    paid_at = now - timedelta(days=40)
    subscription = scheduled_cancellation(plan, status=Status.EXPIRED, access_starts_at=now - timedelta(days=70))
    paid = {"status": Payment.Status.CONFIRMED, "paid_at": paid_at} if already_synced else {}
    make_renewal(subscription, **paid)
    asaas.payments["pay_renovacao"] = "CONFIRMED"
    asaas.payment_dates["pay_renovacao"] = paid_at.date().isoformat()

    assert run()["canceled"] == 1
    assert asaas.deletes == ["sub_cancelada"]


@pytest.mark.parametrize("gateway_status", ["PENDING", "OVERDUE", None], ids=["pendente", "vencida", "removida"])
def test_unpaid_renewal_does_not_block_the_cancellation(asaas, plan, gateway_status):
    subscription = scheduled_cancellation(plan, access_starts_at=timezone.now() - timedelta(days=30))
    make_renewal(subscription)
    if gateway_status:
        asaas.payments["pay_renovacao"] = gateway_status

    assert run()["canceled"] == 1


def test_payment_of_the_finished_period_does_not_block_the_cancellation(asaas, plan):
    paid_at = timezone.now() - timedelta(days=30)
    subscription = scheduled_cancellation(plan, access_starts_at=paid_at)
    make_renewal(subscription, status=Payment.Status.RECEIVED, paid_at=paid_at)

    assert run()["canceled"] == 1


def test_time_limit_stops_the_run(asaas, plan):
    scheduled_cancellation(plan, "primeira")
    scheduled_cancellation(plan, "segunda")
    asaas.failures["sub_primeira"] = SoftTimeLimitExceeded()

    with pytest.raises(SoftTimeLimitExceeded):
        run()

    assert asaas.deletes == ["sub_primeira"]

    asaas.failures.clear()
    run()
    assert asaas.deletes == ["sub_primeira", "sub_segunda", "sub_primeira"]


def test_repeated_failures_go_to_the_end_of_the_queue(asaas, plan):
    scheduled_cancellation(plan, "falha", access_ends_at=timezone.now() - timedelta(days=9))
    asaas.failures["sub_falha"] = 500
    run()
    scheduled_cancellation(plan, "nova")
    Subscription.objects.filter(gateway_subscription_id="sub_nova").update(
        updated_at=timezone.now() - timedelta(minutes=5)
    )

    run()

    assert asaas.deletes == ["sub_falha", "sub_nova", "sub_falha"]


def test_grace_period_ends_even_without_a_configured_gateway(asaas, plan, settings):
    settings.ASAAS_API_KEY = ""
    past_due = make_subscription(
        plan, "vencida", status=Status.PAST_DUE, grace_period_ends_at=timezone.now() - timedelta(minutes=1)
    )
    scheduled = scheduled_cancellation(plan)

    result = run()

    past_due.refresh_from_db()
    scheduled.refresh_from_db()
    assert past_due.status == Status.SUSPENDED
    assert scheduled.cancel_at_period_end is True
    assert (result["suspended"], result["failed"], result["pending"]) == (1, 1, 1)


def test_automatic_closing_can_be_turned_off(asaas, plan, settings, caplog):
    settings.BILLING_AUTO_CANCEL_ENABLED = False
    subscription = scheduled_cancellation(
        plan, status=Status.PAST_DUE, grace_period_ends_at=timezone.now() - timedelta(minutes=1)
    )
    make_plan_change(make_subscription(plan, "nova"), "sub_antiga")

    result = run()

    assert result == {"suspended": 1, "canceled": 0, "previous_canceled": 0, "failed": 0, "pending": 2}
    assert asaas.deletes == []
    assert "billing_auto_cancel_disabled pending=2" in caplog.text

    call_command("reconcile_billing", stdout=StringIO())
    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert sorted(asaas.deletes) == ["sub_antiga", "sub_cancelada"]


@pytest.mark.parametrize(
    "configured, expected",
    [
        ({}, [True, False, 50, 3600, 3600]),
        (
            {
                "BILLING_RECONCILIATION_ENABLED": "False",
                "BILLING_AUTO_CANCEL_ENABLED": "True",
                "BILLING_RECONCILIATION_BATCH_SIZE": "7",
                "BILLING_RECONCILIATION_INTERVAL_MINUTES": "15",
            },
            [False, True, 7, 900, 900],
        ),
    ],
    ids=["padrão", "definidas no ambiente"],
)
def test_reconciliation_settings_are_read_from_the_environment(configured, expected):
    env = {
        key: value
        for key, value in os.environ.items()
        if not key.startswith("BILLING_RECONCILIATION_") and key != "BILLING_AUTO_CANCEL_ENABLED"
    }
    env.update(configured, DJANGO_SETTINGS_MODULE="config.settings.test")
    code = """
import json
from django.conf import settings as s
beat = s.CELERY_BEAT_SCHEDULE
print(json.dumps([
    s.BILLING_RECONCILIATION_ENABLED,
    s.BILLING_AUTO_CANCEL_ENABLED,
    s.BILLING_RECONCILIATION_BATCH_SIZE,
    beat["billing-reconcile-payments"]["schedule"],
    beat["billing-reconcile-subscriptions"]["schedule"],
]))
"""

    result = subprocess.run(  # noqa: S603
        [sys.executable, "-c", code],
        cwd=django_settings.BASE_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=True,
        timeout=60,
    )

    assert json.loads(result.stdout.strip().splitlines()[-1]) == expected


def snapshot():
    return [list(model.objects.order_by("pk").values()) for model in (Subscription, BillingOrder, Payment)]


def test_dry_run_changes_nothing_and_lists_what_the_real_run_closes(asaas, plan, monkeypatch):
    now = timezone.now()
    scheduled_cancellation(plan, "ativa")
    scheduled_cancellation(plan, "atraso", status=Status.PAST_DUE, grace_period_ends_at=now - timedelta(minutes=1))
    scheduled_cancellation(plan, "expirada", status=Status.EXPIRED)
    scheduled_cancellation(plan, "futura", ended=False)
    make_subscription(plan, "vencida", status=Status.PAST_DUE, grace_period_ends_at=now - timedelta(minutes=1))
    paid = scheduled_cancellation(plan, "paga", access_starts_at=now - timedelta(days=30))
    make_renewal(paid, status=Payment.Status.CONFIRMED, paid_at=now)
    make_plan_change(make_subscription(plan, "nova"), "sub_antiga")
    before = snapshot()
    requests = []
    with monkeypatch.context() as patch:
        patch.setattr("httpx.Client", lambda *args, **kwargs: requests.append(args) or pytest.fail("chamou o Asaas"))
        output = StringIO()
        call_command("reconcile_billing", "--dry-run", stdout=output)
    text = output.getvalue()

    assert (requests, asaas.deletes) == ([], [])
    assert snapshot() == before
    listed = {
        line.split("recorrência=")[1].split()[0] for line in text.splitlines() if line.startswith("ENCERRAR")
    }
    suspended = {line.split("assinatura=")[1].split()[0] for line in text.splitlines() if line.startswith("SUSPENDER")}
    assert listed == {"sub_ativa", "sub_atraso", "sub_expirada", "sub_antiga"}
    assert len(suspended) == 2
    assert "ADIAR" in text and "sub_paga" in text
    assert "4 a encerrar, 2 a suspender, 1 adiada" in text
    assert "Plano fictício" in text
    assert "example.test" not in text and "Pessoa" not in text

    call_command("reconcile_billing", stdout=StringIO())

    assert set(asaas.deletes) == listed
    assert set(map(str, Subscription.objects.exclude(suspended_at=None).values_list("pk", flat=True))) == suspended


def test_dry_run_can_be_limited_to_one_order(plan):
    make_plan_change(make_subscription(plan, "nova"), "sub_antiga")
    output = StringIO()

    call_command("reconcile_billing", "--dry-run", "--order", "00000000-0000-0000-0000-000000000000", stdout=output)

    assert "0 a encerrar, 0 a suspender, 0 adiadas" in output.getvalue()


def test_expired_grace_suspends(plan):
    now = timezone.now()
    expired = make_subscription(
        plan, "vencida", status=Status.PAST_DUE, grace_period_ends_at=now - timedelta(minutes=1)
    )
    tolerated = make_subscription(
        plan, "tolerada", status=Status.PAST_DUE, grace_period_ends_at=now + timedelta(days=1)
    )

    assert run()["suspended"] == 1
    assert run()["suspended"] == 0

    expired.refresh_from_db()
    tolerated.refresh_from_db()
    assert expired.status == Status.SUSPENDED
    assert expired.suspended_at is not None
    assert tolerated.status == Status.PAST_DUE


def test_suspension_does_not_hide_a_due_cancellation(asaas, plan):
    """Quem cancelou e entrou em atraso também precisa parar de ser cobrado."""

    subscription = scheduled_cancellation(
        plan, status=Status.PAST_DUE, grace_period_ends_at=timezone.now() - timedelta(minutes=1)
    )

    run()

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert asaas.deletes == ["sub_cancelada"]


def test_access_after_period_end_does_not_hide_a_due_cancellation(asaas, plan, settings):
    """O acesso depois do fim do período marca a assinatura como expirada antes da reconciliação."""

    settings.BILLING_REQUIRE_SUBSCRIPTION = True
    subscription = scheduled_cancellation(plan)
    get_entitlement(subscription.user)
    subscription.refresh_from_db()
    assert subscription.status == Status.EXPIRED

    assert run()["canceled"] == 1
    assert run()["canceled"] == 0

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert asaas.deletes == ["sub_cancelada"]


def test_period_end_falls_back_to_the_current_period(asaas, plan):
    scheduled_cancellation(plan, access_ends_at=None, current_period_end=timezone.now() - timedelta(minutes=1))

    assert run()["canceled"] == 1
    assert asaas.deletes == ["sub_cancelada"]


@pytest.mark.parametrize("order_status", [BillingOrder.Status.PAID, BillingOrder.Status.CANCELED])
def test_previous_recurrence_is_closed_after_plan_change(asaas, plan, order_status):
    order = make_plan_change(make_subscription(plan, "nova"), "sub_antiga", order_status)
    asaas.failures["sub_antiga"] = 500

    assert run()["failed"] == 1
    order.refresh_from_db()
    assert order.metadata["previous_subscription_cancel_pending"] is True

    asaas.failures.clear()
    assert run()["previous_canceled"] == 1
    assert run()["previous_canceled"] == 0
    order.refresh_from_db()
    assert order.metadata["previous_subscription_cancel_pending"] is False
    assert order.metadata["previous_subscription_canceled_at"]
    assert asaas.deletes == ["sub_antiga", "sub_antiga"]


def make_monthly_subscriber(plan):
    now = timezone.now()
    subscription = make_subscription(
        plan, "mensal", started_at=now, access_starts_at=now, access_ends_at=now + timedelta(days=20)
    )
    monthly = make_plan_change(subscription, "")
    monthly.metadata = {}
    monthly.save(update_fields=["metadata"])
    subscription.billing_order = monthly
    subscription.save(update_fields=["billing_order"])
    return subscription


def start_yearly_checkout(subscription, billing_model):
    """Contrata o anual do mesmo plano; a cobrança ``pay_anual`` fica pendente."""

    installments = 12 if billing_model == PlanPrice.BillingModel.INSTALLMENT else 1
    yearly = PlanPrice.objects.create(
        plan=subscription.plan,
        name="Anual",
        slug="anual-reconciliacao",
        total_amount="999.00",
        billing_interval=PlanPrice.BillingInterval.YEARLY,
        billing_model=billing_model,
        installments_enabled=installments > 1,
        min_installments=min(installments, 2),
        max_installments=installments,
    )
    gateway = Mock()
    gateway.create_customer.return_value = {"id": "cus_ficticio"}
    gateway.create_recurring_subscription.return_value = {"id": "sub_anual"}
    gateway.list_subscription_payments.return_value = {"data": [{"id": "pay_anual", "subscription": "sub_anual"}]}
    gateway.create_single_payment.return_value = {"id": "pay_anual"}
    gateway.create_installment_payment.return_value = {
        "id": "pay_anual", "installment": "ins_anual", "installmentNumber": 1
    }
    gateway.list_installment_payments.return_value = {"data": []}
    return create_checkout_order(
        user=subscription.user,
        plan_price=yearly,
        checkout_data={"installmentCount": installments},
        idempotency_key="troca-ficticia",
        gateway=gateway,
    ).order


def pay_yearly(subscription):
    payment = Payment.objects.get(gateway_payment_id="pay_anual")
    payment.status = Payment.Status.CONFIRMED
    payment.paid_at = timezone.now()
    payment.save(update_fields=["status", "paid_at"])
    return SubscriptionAccessService.activate_from_payment(subscription, payment)


@pytest.mark.parametrize("billing_model", PlanPrice.BillingModel.values)
def test_monthly_to_yearly_in_the_same_plan_closes_the_monthly_recurrence(asaas, plan, billing_model):
    subscription = make_monthly_subscriber(plan)
    start_yearly_checkout(subscription, billing_model)
    assert run()["previous_canceled"] == 0  # sem pagamento, a mensal continua

    activated = pay_yearly(subscription)

    assert activated.access_ends_at == activated.access_starts_at + relativedelta(years=1)
    assert run()["previous_canceled"] == 1
    assert asaas.deletes == ["sub_mensal"]


@pytest.mark.parametrize("billing_model", PlanPrice.BillingModel.values)
def test_replaced_recurrence_is_closed_even_if_the_order_was_not_created_as_a_change(asaas, plan, billing_model):
    """Contratação criada antes de a mudança de modalidade contar como troca, e paga só depois."""

    subscription = make_monthly_subscriber(plan)
    order = start_yearly_checkout(subscription, billing_model)
    order.metadata = {**order.metadata, "is_plan_change": False}
    order.save(update_fields=["metadata"])

    pay_yearly(subscription)

    order.refresh_from_db()
    assert order.metadata["previous_subscription_cancel_pending"] is True
    assert order.metadata["previous_gateway_subscription_id"] == "sub_mensal"
    assert run()["previous_canceled"] == 1
    assert asaas.deletes == ["sub_mensal"]


def test_renewal_of_the_same_order_closes_nothing(asaas, plan):
    subscription = make_monthly_subscriber(plan)
    renewal = make_renewal(
        subscription,
        billing_order=subscription.billing_order,
        status=Payment.Status.CONFIRMED,
        paid_at=timezone.now(),
    )

    SubscriptionAccessService.activate_from_payment(subscription, renewal)

    subscription.billing_order.refresh_from_db()
    assert "previous_subscription_cancel_pending" not in subscription.billing_order.metadata
    assert run()["previous_canceled"] == 0
    assert asaas.deletes == []


def test_renewal_after_the_switch_does_not_close_again(asaas, plan):
    subscription = make_monthly_subscriber(plan)
    order = start_yearly_checkout(subscription, PlanPrice.BillingModel.RECURRING)
    activated = pay_yearly(subscription)
    run()
    renewal = make_renewal(
        activated, billing_order=order, status=Payment.Status.CONFIRMED, paid_at=timezone.now()
    )

    SubscriptionAccessService.activate_from_payment(activated, renewal)

    assert run()["previous_canceled"] == 0
    assert asaas.deletes == ["sub_mensal"]


@pytest.mark.parametrize("billing_model", PlanPrice.BillingModel.values)
def test_trial_conversion_closes_nothing(asaas, plan, billing_model):
    trial = make_subscription(
        plan,
        "teste",
        status=Status.TRIALING,
        gateway_subscription_id="",
        trial_ends_at=timezone.now() + timedelta(days=5),
    )
    order = start_yearly_checkout(trial, billing_model)

    activated = pay_yearly(trial)

    order.refresh_from_db()
    assert activated.status == Status.ACTIVE
    assert "previous_subscription_cancel_pending" not in order.metadata
    assert run()["previous_canceled"] == 0
    assert asaas.deletes == []


def test_current_recurrence_is_never_closed_as_previous(asaas, plan):
    order = make_plan_change(make_subscription(plan, "nova"), "sub_nova")

    run()

    order.refresh_from_db()
    assert order.metadata["previous_subscription_cancel_pending"] is False
    assert asaas.deletes == []


def test_disabled_reconciliation_does_nothing(asaas, plan, settings):
    settings.BILLING_RECONCILIATION_ENABLED = False
    scheduled_cancellation(plan)

    run()

    assert asaas.deletes == []


def test_command_uses_the_same_service(asaas, plan):
    subscription = scheduled_cancellation(plan)
    make_plan_change(make_subscription(plan, "nova"), "sub_antiga")
    output = StringIO()

    call_command("reconcile_billing", stdout=output)

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert sorted(asaas.deletes) == ["sub_antiga", "sub_cancelada"]
    assert "1 contratos, 0 falhas, 0 suspensões, 1 cancelamentos efetivados e 1 recorrências" in output.getvalue()


def test_lifecycle_is_scheduled():
    assert reconcile_subscription_lifecycle.name in {
        entry["task"] for entry in django_settings.CELERY_BEAT_SCHEDULE.values()
    }


@pytest.mark.skipif(connection.vendor != "postgresql", reason="O SQLite não trava linhas.")
@pytest.mark.django_db(transaction=True)
def test_simultaneous_runs_cancel_once(asaas, plan):
    """A segunda execução começa enquanto a primeira espera o Asaas."""

    subscription = scheduled_cancellation(plan)
    make_plan_change(make_subscription(plan, "nova"), "sub_antiga")
    results = []

    def other_worker():
        try:
            results.append(run())
        finally:
            connection.close()

    def overlap():
        asaas.on_delete = None
        worker = threading.Thread(target=other_worker)
        worker.start()
        worker.join(timeout=10)
        assert not worker.is_alive()

    asaas.on_delete = overlap
    first = run()

    subscription.refresh_from_db()
    assert subscription.status == Status.CANCELED
    assert sorted(asaas.deletes) == ["sub_antiga", "sub_cancelada"]
    assert first["canceled"] + results[0]["canceled"] == 1
    assert first["previous_canceled"] + results[0]["previous_canceled"] == 1
    assert first["failed"] + results[0]["failed"] == 0
