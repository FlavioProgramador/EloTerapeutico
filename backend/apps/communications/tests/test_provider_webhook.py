"""Webhook de status do WhatsApp: autenticação, repetição, ordem e isolamento."""

from __future__ import annotations

from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.db import OperationalError
from rest_framework.test import APIClient

from apps.organizations.models import Organization
from apps.users.models import User

from ..models import Communication

pytestmark = pytest.mark.django_db

URL = "/api/v1/communications/webhooks/whatsapp/"
TOKEN = "token-ficticio-do-webhook"
Status = Communication.Status


@pytest.fixture(autouse=True)
def webhook_settings(settings):
    settings.WHATSAPP_PROVIDER = "meta"
    settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN = TOKEN
    settings.CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "testes-webhook-whatsapp",
        }
    }
    cache.clear()
    yield
    cache.clear()


def make_message(slug: str, message_id: str, **fields) -> Communication:
    owner = User.objects.create_user(
        email=f"{slug}@example.test", full_name=f"Terapeuta {slug.title()}", password="SenhaFicticia2026!"
    )
    organization = Organization.objects.create(
        name=f"Clínica {slug.title()}",
        slug=f"clinica-{slug}",
        organization_type=Organization.Type.CLINIC,
        status=Organization.Status.ACTIVE,
        created_by=owner,
    )
    defaults = {
        "channel": Communication.Channel.WHATSAPP,
        "status": Status.SENT,
        "idempotency_key": f"webhook:{slug}",
        "provider_message_id": message_id,
    }
    return Communication.objects.create(organization=organization, owner=owner, **{**defaults, **fields})


@pytest.fixture
def message():
    return make_message("webhook", "wamid.ficticio-1")


def send(status: str, *, event="evt-1", message_id="wamid.ficticio-1", token=TOKEN, url=URL, **extra):
    client = APIClient(raise_request_exception=False)
    payload = {"event_id": event, "provider_message_id": message_id, "status": status, **extra}
    return client.post(url, payload, format="json", headers={"X-Webhook-Token": token})


def snapshot(communication) -> dict:
    return Communication.objects.filter(pk=communication.pk).values().get()


# Autenticação -------------------------------------------------------------


@pytest.mark.parametrize("token", ["", "token-errado", TOKEN + "x", "inválido"])
def test_wrong_token_changes_nothing(message, token):
    before = snapshot(message)

    response = send("read", token=token)

    assert response.status_code == 401
    assert snapshot(message) == before
    # O evento recusado não pode ser dado como visto: o verdadeiro ainda vai chegar.
    assert send("read").data == {"status": "processed"}


def test_unconfigured_token_never_authenticates(settings, message):
    settings.WHATSAPP_WEBHOOK_VERIFY_TOKEN = ""
    before = snapshot(message)

    assert send("read", token="").status_code == 401
    assert snapshot(message) == before


@pytest.mark.parametrize("case", ["outro-provedor", "desligado"])
def test_disabled_provider_is_refused(settings, message, case):
    url = URL
    if case == "outro-provedor":
        url = URL.replace("whatsapp", "telegram")
    else:
        settings.WHATSAPP_PROVIDER = ""
    before = snapshot(message)

    assert send("read", url=url).status_code == 503
    assert snapshot(message) == before


def test_requests_are_limited(message):
    cache.set("communications:rate:webhook:whatsapp", 240, timeout=60)

    assert send("read").status_code == 429


# Conteúdo -----------------------------------------------------------------


@pytest.mark.parametrize(
    "payload",
    [
        {"event_id": "", "provider_message_id": "wamid.ficticio-1", "status": "read"},
        {"event_id": "evt-1", "provider_message_id": "", "status": "read"},
        {"event_id": "evt-1", "provider_message_id": "wamid.ficticio-1", "status": "canceled"},
        ["evt-1", "wamid.ficticio-1", "read"],
    ],
    ids=["sem-evento", "sem-mensagem", "status-desconhecido", "lista"],
)
def test_malformed_event_changes_nothing(message, payload):
    before = snapshot(message)

    response = APIClient().post(URL, payload, format="json", headers={"X-Webhook-Token": TOKEN})

    assert response.status_code == 400
    assert snapshot(message) == before


@pytest.mark.parametrize(
    ("status", "timestamp"),
    [("sent", "sent_at"), ("delivered", "delivered_at"), ("read", "read_at"), ("failed", "failed_at")],
)
def test_each_status_is_recorded_with_its_time(status, timestamp):
    message = make_message("webhook", "wamid.ficticio-1", status=Status.PROCESSING)

    assert send(status).data == {"status": "processed"}

    message.refresh_from_db()
    assert message.status == status
    assert getattr(message, timestamp) is not None


def test_event_reaches_only_the_message_it_names(message):
    """O aviso identifica a mensagem; o corpo não escolhe clínica nem canal."""

    neighbour = make_message("vizinha", "wamid.ficticio-2")
    same_id_by_email = make_message(
        "email", "wamid.ficticio-1", channel=Communication.Channel.EMAIL
    )
    before = snapshot(neighbour), snapshot(same_id_by_email)

    response = send("read", organization=str(neighbour.organization_id))

    message.refresh_from_db()
    assert message.status == Status.READ
    assert (snapshot(neighbour), snapshot(same_id_by_email)) == before
    assert response.data == {"status": "processed"}  # nenhum dado da mensagem volta na resposta


def test_unknown_message_is_ignored(message):
    before = snapshot(message)

    assert send("read", message_id="wamid.desconhecida").data == {"status": "ignored"}
    assert snapshot(message) == before


# Repetição e ordem --------------------------------------------------------


def test_repeated_event_changes_nothing(message):
    assert send("delivered").data == {"status": "processed"}
    before = snapshot(message)

    # Mesmo evento, mesmo que o conteúdo venha alterado.
    assert send("delivered").data == {"status": "duplicate"}
    assert send("failed").data == {"status": "duplicate"}
    assert snapshot(message) == before


@pytest.mark.parametrize(
    ("current", "late"),
    [
        (Status.DELIVERED, "sent"),
        (Status.READ, "sent"),
        (Status.READ, "delivered"),
        (Status.READ, "read"),
        (Status.READ, "failed"),
        (Status.RESPONDED, "read"),
    ],
)
def test_late_event_does_not_move_the_status_backwards(current, late):
    """O provedor não garante a ordem: "enviada" pode chegar depois de "lida"."""

    message = make_message("webhook", "wamid.ficticio-1", status=current)
    before = snapshot(message)

    assert send(late, event="evt-atrasado").status_code == 200
    assert snapshot(message) == before


def test_event_can_be_redelivered_after_a_database_failure(message):
    with patch.object(Communication, "save", side_effect=OperationalError("banco fora do ar")):
        assert send("read").status_code >= 500

    # O provedor reenvia o que não foi confirmado; o reenvio não é repetição.
    assert send("read").data == {"status": "processed"}
    message.refresh_from_db()
    assert message.status == Status.READ
