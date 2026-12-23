"""Fila de webhooks de cobrança: reserva, processamento, falha e repetição."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from functools import partial
from unittest.mock import patch

import httpx
import pytest
from django.db import OperationalError
from django.utils import timezone

from apps.billing.integrations.asaas.webhooks import processor
from apps.billing.models import Payment, Plan, Subscription, WebhookEvent
from apps.billing.tasks import webhooks as webhook_tasks
from apps.billing.tasks.webhooks import (
    dispatch_pending_webhook_events,
    process_webhook_event_task,
)
from apps.core.tests.celery_tasks import run_task
from apps.users.models import User

pytestmark = pytest.mark.django_db

Status = WebhookEvent.Status
PAYMENT_ID = "pay_ficticio"


class FakeAsaas:
    """API do Asaas falsificada na camada HTTP; o cliente é o de produção."""

    def __init__(self):
        self.status_code = 200
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.status_code != 200:
            return httpx.Response(self.status_code, json={"errors": [{"description": "detalhe interno"}]})
        return httpx.Response(
            200,
            json={
                "id": PAYMENT_ID,
                "subscription": "sub_ficticia",
                "status": "CONFIRMED",
                "value": 89.9,
                "dueDate": "2026-12-20",
                "confirmedDate": "2026-12-20",
            },
        )


@pytest.fixture(autouse=True)
def asaas(monkeypatch):
    fake = FakeAsaas()
    monkeypatch.setattr(httpx, "Client", partial(httpx.Client, transport=httpx.MockTransport(fake)))
    # O cliente espera entre as tentativas de leitura; o teste não precisa esperar.
    monkeypatch.setattr("apps.billing.integrations.asaas.client.time.sleep", lambda _seconds: None)
    return fake


@pytest.fixture
def plan():
    return Plan.objects.create(name="Plano Fictício", slug="plano-ficticio-fila", price=Decimal("89.90"))


def make_subscription(plan, name: str) -> Subscription:
    user = User.objects.create_user(
        email=f"{name}@example.test", full_name=f"Terapeuta {name.title()}", password="SenhaFicticia2026!"
    )
    return Subscription.objects.create(
        user=user, plan=plan, status=Subscription.Status.PENDING, gateway_subscription_id=f"sub_{name}"
    )


@pytest.fixture
def subscription(plan):
    return make_subscription(plan, "ficticia")


def make_event(identifier: str = "evt_ficticio", **fields) -> WebhookEvent:
    defaults = {
        "gateway_name": "ASAAS",
        "event_id": identifier,
        "event_type": "PAYMENT_CONFIRMED",
        "payload_hash": identifier.ljust(64, "0"),
        "payload": {"payment": {"id": PAYMENT_ID, "value": 1}},
    }
    return WebhookEvent.objects.create(**{**defaults, **fields})


# Processamento ------------------------------------------------------------


def test_payment_is_confirmed_with_gateway_data_only_for_its_owner(plan, subscription, asaas):
    """O valor vale o que o gateway confirma, não o que veio no corpo do aviso."""

    neighbour = make_subscription(plan, "vizinha")
    event = make_event()

    run_task(process_webhook_event_task, event.pk)

    event.refresh_from_db()
    subscription.refresh_from_db()
    neighbour.refresh_from_db()
    payment = Payment.objects.get()
    assert (event.status, event.processed) == (Status.PROCESSED, True)
    assert (payment.gateway_payment_id, payment.amount) == (PAYMENT_ID, Decimal("89.90"))
    assert payment.user == subscription.user
    assert subscription.status == Subscription.Status.ACTIVE
    assert neighbour.status == Subscription.Status.PENDING
    assert [request.url.path for request in asaas.requests] == [f"/v3/payments/{PAYMENT_ID}"]


def test_repeated_task_does_not_charge_or_extend_access_again(subscription, asaas):
    event = make_event()

    run_task(process_webhook_event_task, event.pk)
    subscription.refresh_from_db()
    event.refresh_from_db()
    before = (subscription.access_ends_at, subscription.updated_at, event.processed_at, event.attempt_count)
    run_task(process_webhook_event_task, event.pk)

    subscription.refresh_from_db()
    event.refresh_from_db()
    assert (subscription.access_ends_at, subscription.updated_at, event.processed_at, event.attempt_count) == before
    assert Payment.objects.count() == 1
    assert len(asaas.requests) == 1


def test_gateway_outage_changes_nothing_and_schedules_a_new_attempt(subscription, asaas):
    asaas.status_code = 503
    event = make_event()

    run_task(process_webhook_event_task, event.pk)

    event.refresh_from_db()
    subscription.refresh_from_db()
    assert event.status == Status.RETRY
    assert event.next_retry_at > timezone.now()
    assert "detalhe interno" not in event.last_error
    assert subscription.status == Subscription.Status.PENDING
    assert not Payment.objects.exists()

    asaas.status_code = 200
    run_task(process_webhook_event_task, event.pk)
    event.refresh_from_db()
    assert (event.status, event.last_error, event.next_retry_at) == (Status.PROCESSED, "", None)
    assert Payment.objects.count() == 1


def test_event_that_keeps_failing_stops_at_the_limit(settings, subscription, asaas):
    settings.BILLING_WEBHOOK_MAX_RETRIES = 2
    asaas.status_code = 503
    event = make_event()

    run_task(process_webhook_event_task, event.pk)
    run_task(process_webhook_event_task, event.pk)

    event.refresh_from_db()
    assert (event.status, event.attempt_count, event.next_retry_at) == (Status.FAILED, 2, None)
    with patch.object(process_webhook_event_task, "apply_async") as publish:
        assert dispatch_pending_webhook_events() == 0
    publish.assert_not_called()


def test_database_failure_returns_the_event_to_the_queue(subscription):
    """O pagamento já foi gravado quando o banco cai: repetir não pode duplicar."""

    event = make_event()
    with (
        patch.object(processor, "finish_event", side_effect=OperationalError("banco fora do ar")),
        pytest.raises(OperationalError),
    ):
        run_task(process_webhook_event_task, event.pk)

    event.refresh_from_db()
    assert event.status == Status.RETRY
    assert event.attempt_count == 4  # a primeira tentativa e as três novas
    assert event.next_retry_at > timezone.now()
    assert "banco" not in event.last_error

    run_task(process_webhook_event_task, event.pk)
    event.refresh_from_db()
    assert event.status == Status.PROCESSED
    assert Payment.objects.count() == 1


@pytest.mark.parametrize("status", [Status.PROCESSED, Status.IGNORED, Status.FAILED])
def test_failure_does_not_reopen_an_event_finished_by_another_worker(monkeypatch, status):
    event = make_event()

    def finished_elsewhere(_event):
        WebhookEvent.objects.filter(pk=event.pk).update(
            status=status,
            processed=status != Status.FAILED,
            processed_at=None if status == Status.FAILED else timezone.now(),
        )
        raise OperationalError("conexão perdida")

    monkeypatch.setattr(webhook_tasks, "process_webhook_event", finished_elsewhere)
    with pytest.raises(OperationalError):
        run_task(process_webhook_event_task, event.pk)

    event.refresh_from_db()
    assert (event.status, event.next_retry_at, event.last_error) == (status, None, "")


def test_task_ignores_an_event_that_no_longer_exists(asaas):
    assert run_task(process_webhook_event_task, 999_999) is None
    assert asaas.requests == []


# Despacho -----------------------------------------------------------------


def test_dispatch_reserves_each_due_event_once(settings):
    settings.BILLING_WEBHOOK_RESERVATION_TIMEOUT_MINUTES = 5
    now = timezone.now()
    due = [
        make_event("evt_recebido"),
        make_event("evt_nova_tentativa", status=Status.RETRY, next_retry_at=now - timedelta(seconds=1)),
        make_event("evt_reserva_vencida", status=Status.PROCESSING, next_retry_at=now - timedelta(seconds=1)),
    ]
    untouched = [
        make_event("evt_futuro", status=Status.RETRY, next_retry_at=now + timedelta(minutes=1)),
        make_event("evt_reservado", status=Status.PROCESSING, next_retry_at=now + timedelta(minutes=1)),
        make_event("evt_falhou", status=Status.FAILED),
        make_event("evt_ignorado", status=Status.IGNORED, processed=True, processed_at=now),
        make_event("evt_processado", status=Status.PROCESSED, processed=True, processed_at=now),
    ]
    snapshot = {event.pk: (event.status, event.next_retry_at) for event in untouched}

    with patch.object(process_webhook_event_task, "apply_async") as publish:
        assert dispatch_pending_webhook_events() == 3
        assert dispatch_pending_webhook_events() == 0

    published = sorted((call.kwargs for call in publish.call_args_list), key=lambda item: item["args"])
    assert published == [{"args": [event.pk], "queue": "default"} for event in due]
    for event in due:
        event.refresh_from_db()
        assert event.status == Status.PROCESSING
        assert event.next_retry_at >= now + timedelta(minutes=5)
    for event in untouched:
        event.refresh_from_db()
        assert (event.status, event.next_retry_at) == snapshot[event.pk]


def test_dispatch_takes_the_oldest_events_first_within_the_batch(settings):
    settings.BILLING_WEBHOOK_DISPATCH_BATCH_SIZE = 1
    newest, oldest = make_event("evt_novo"), make_event("evt_antigo")
    WebhookEvent.objects.filter(pk=oldest.pk).update(received_at=timezone.now() - timedelta(hours=1))

    with patch.object(process_webhook_event_task, "apply_async") as publish:
        assert dispatch_pending_webhook_events() == 1

    publish.assert_called_once_with(args=[oldest.pk], queue="default")
    newest.refresh_from_db()
    assert newest.status == Status.RECEIVED


def test_broker_failure_returns_only_the_affected_event(subscription):
    lost, sent = make_event("evt_perdido"), make_event("evt_publicado")
    WebhookEvent.objects.filter(pk=lost.pk).update(received_at=timezone.now() - timedelta(hours=1))

    with patch.object(
        process_webhook_event_task, "apply_async", side_effect=[ConnectionError("senha-do-redis"), None]
    ):
        assert dispatch_pending_webhook_events() == 1

    lost.refresh_from_db()
    sent.refresh_from_db()
    assert lost.status == Status.RETRY
    assert timezone.now() < lost.next_retry_at <= timezone.now() + timedelta(seconds=30)
    assert "senha-do-redis" not in lost.last_error
    assert sent.status == Status.PROCESSING


def test_event_processed_before_the_broker_error_is_not_reopened(subscription, asaas):
    """A mensagem chegou ao worker, mas a confirmação da fila se perdeu."""

    event = make_event()

    def deliver_then_fail(*, args, queue):
        run_task(process_webhook_event_task, *args)
        raise ConnectionError("confirmação perdida")

    with patch.object(process_webhook_event_task, "apply_async", side_effect=deliver_then_fail):
        dispatch_pending_webhook_events()

    event.refresh_from_db()
    assert (event.status, event.next_retry_at, event.last_error) == (Status.PROCESSED, None, "")


def test_event_that_hit_the_limit_is_not_reopened_by_the_broker_error(settings, subscription, asaas):
    """O worker esgotou as tentativas antes de a confirmação da fila se perder."""

    settings.BILLING_WEBHOOK_MAX_RETRIES = 1
    asaas.status_code = 503
    event = make_event()

    def deliver_then_fail(*, args, queue):
        run_task(process_webhook_event_task, *args)
        raise ConnectionError("confirmação perdida")

    with patch.object(process_webhook_event_task, "apply_async", side_effect=deliver_then_fail) as publish:
        dispatch_pending_webhook_events()
        dispatch_pending_webhook_events()

    event.refresh_from_db()
    assert publish.call_count == 1
    assert (event.status, event.attempt_count, event.next_retry_at) == (Status.FAILED, 1, None)
