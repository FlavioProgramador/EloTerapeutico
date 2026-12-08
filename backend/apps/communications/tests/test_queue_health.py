"""Saúde da fila de envios exposta em /health/queue/ para monitores externos."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.organizations.models import Organization
from apps.users.models import User

from ..health import queue_health
from ..models import Communication

pytestmark = pytest.mark.django_db


@pytest.fixture
def owner_and_org():
    owner = User.objects.create_user(
        email="fila.saude@example.test",
        password="SenhaForte!2026",
        full_name="Pessoa Fictícia",
    )
    organization = Organization.objects.create(
        name="Clínica Fictícia",
        slug="clinica-fila-saude",
        organization_type=Organization.Type.INDIVIDUAL,
        status=Organization.Status.ACTIVE,
        created_by=owner,
    )
    return owner, organization


def _message(owner_and_org, key: str, **fields) -> Communication:
    owner, organization = owner_and_org
    message = Communication.objects.create(
        organization=organization,
        owner=owner,
        channel=Communication.Channel.EMAIL,
        idempotency_key=key,
        **fields,
    )
    return message


def test_empty_queue_is_healthy(client):
    response = client.get("/health/queue/")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "oldest_pending_minutes": 0}


def test_recent_pending_message_is_still_healthy(owner_and_org, client):
    now = timezone.now()
    _message(owner_and_org, "recente", status=Communication.Status.QUEUED, queued_at=now - timedelta(minutes=3))

    response = client.get("/health/queue/")

    assert response.status_code == 200
    assert response.json()["oldest_pending_minutes"] == 3


@override_settings(COMMUNICATIONS_HEALTH_MAX_DELAY_MINUTES=10)
def test_message_due_longer_than_limit_marks_queue_delayed(owner_and_org, client):
    now = timezone.now()
    _message(owner_and_org, "atrasada", status=Communication.Status.QUEUED, queued_at=now - timedelta(minutes=25))

    response = client.get("/health/queue/")

    assert response.status_code == 503
    assert response.json() == {"status": "delayed", "oldest_pending_minutes": 25}


def test_future_schedule_and_pending_retry_do_not_count(owner_and_org):
    now = timezone.now()
    _message(
        owner_and_org,
        "agendada",
        status=Communication.Status.SCHEDULED,
        scheduled_at=now + timedelta(hours=2),
    )
    _message(
        owner_and_org,
        "retentativa",
        status=Communication.Status.QUEUED,
        queued_at=now - timedelta(hours=1),
        next_retry_at=now + timedelta(minutes=5),
    )

    assert queue_health(now=now)["status"] == "ok"


def test_overdue_schedule_uses_its_scheduled_time(owner_and_org):
    now = timezone.now()
    _message(
        owner_and_org,
        "agendada-vencida",
        status=Communication.Status.SCHEDULED,
        scheduled_at=now - timedelta(minutes=40),
    )

    assert queue_health(now=now) == {"status": "delayed", "oldest_pending_minutes": 40}


def test_message_stuck_in_processing_marks_queue_delayed(owner_and_org):
    now = timezone.now()
    _message(
        owner_and_org,
        "presa",
        status=Communication.Status.PROCESSING,
        processing_started_at=now - timedelta(hours=1),
    )

    assert queue_health(now=now)["status"] == "delayed"


def test_finished_messages_are_ignored(owner_and_org):
    now = timezone.now()
    for status in (Communication.Status.SENT, Communication.Status.FAILED, Communication.Status.CANCELED):
        _message(owner_and_org, f"fim-{status}", status=status, queued_at=now - timedelta(days=1))

    assert queue_health(now=now)["status"] == "ok"


def test_database_error_returns_error_without_details(client):
    with patch("apps.communications.health.Communication.objects.filter", side_effect=RuntimeError("segredo")):
        response = client.get("/health/queue/")

    assert response.status_code == 503
    assert response.json() == {"status": "error", "oldest_pending_minutes": None}
    assert "segredo" not in response.content.decode()
