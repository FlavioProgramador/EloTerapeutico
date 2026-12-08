# ruff: noqa: F811 - fixtures do módulo de comunicações usadas como parâmetro.
"""Falhas de envio: motivo legível, aviso à clínica e processador que não morre."""

from __future__ import annotations

import pytest
from django.core.management import call_command
from django.test import override_settings

from apps.organizations.models import OrganizationMembership
from apps.users.models import User

from ..models import Communication, CommunicationAttempt, InAppNotification
from ..providers import (
    PROVIDERS,
    CommunicationProvider,
    InvalidRecipient,
    RetryableProviderError,
)
from ..services import create_communication, ensure_default_channels, process_due_communications
from .test_communications import (  # noqa: F401 - fixtures
    authenticated_client,
    patient,
    therapist,
)

pytestmark = [
    pytest.mark.django_db(transaction=True),
    pytest.mark.usefixtures("_no_subscription"),
]


@pytest.fixture
def _no_subscription():
    with override_settings(BILLING_REQUIRE_SUBSCRIPTION=False):
        yield


class RejectingProvider(CommunicationProvider):
    name = "rejeita"

    def send(self, communication, recipient):
        raise InvalidRecipient("Destinatário de e-mail inválido.")


class DownProvider(CommunicationProvider):
    name = "fora-do-ar"

    def send(self, communication, recipient):
        raise RetryableProviderError("O servidor SMTP recusou a conexão.")


def _reception(therapist):
    desk = User.objects.create_user(
        email="recepcao.falhas@example.test",
        password="SenhaForte123!",
        full_name="Recepção Falhas",
        role=User.Role.THERAPIST,
    )
    OrganizationMembership.objects.create(
        organization=therapist.test_organization,
        user=desk,
        role=OrganizationMembership.Role.RECEPTIONIST,
        status=OrganizationMembership.Status.ACTIVE,
    )
    return desk


def _queue(therapist, patient, key="falha:1"):
    organization = therapist.test_organization
    ensure_default_channels(therapist, organization=organization)
    return create_communication(
        organization=organization,
        owner=therapist,
        created_by=therapist,
        patient=patient,
        channel=Communication.Channel.EMAIL,
        category=Communication.Category.PATIENT_MESSAGE,
        subject="Lembrete",
        body="Olá",
        idempotency_key=key,
    )


def test_permanent_failure_keeps_the_reason_and_warns_owner_and_reception(monkeypatch, therapist, patient):
    desk = _reception(therapist)
    monkeypatch.setitem(PROVIDERS, Communication.Channel.EMAIL, RejectingProvider())
    communication = _queue(therapist, patient)

    process_due_communications()

    communication.refresh_from_db()
    assert communication.status == Communication.Status.FAILED
    assert communication.metadata["failure_reason"] == "Destinatário de e-mail inválido."
    attempt = CommunicationAttempt.objects.get(communication=communication)
    assert attempt.error_message == "Destinatário de e-mail inválido."
    for user in (therapist, desk):
        note = InAppNotification.objects.get(recipient=user, notification_type="communications.failed")
        assert "Destinatário de e-mail inválido." in note.message
        assert patient.full_name not in note.message
        assert "status=failed" in note.internal_url


def test_giving_up_after_retries_says_so(monkeypatch, therapist, patient):
    monkeypatch.setitem(PROVIDERS, Communication.Channel.EMAIL, DownProvider())
    communication = _queue(therapist, patient)

    with override_settings(COMMUNICATIONS_MAX_ATTEMPTS=1):
        process_due_communications()

    communication.refresh_from_db()
    assert communication.status == Communication.Status.FAILED
    reason = communication.metadata["failure_reason"]
    assert "tentativa" in reason and "O servidor SMTP recusou a conexão." in reason


def test_history_shows_why_it_failed(monkeypatch, therapist, patient, authenticated_client):
    monkeypatch.setitem(PROVIDERS, Communication.Channel.EMAIL, RejectingProvider())
    _queue(therapist, patient)
    process_due_communications()

    rows = authenticated_client.get("/api/v1/communications/", {"status": "failed"}).data["results"]

    assert [row["failure_reason"] for row in rows] == ["Destinatário de e-mail inválido."]


def test_worker_survives_a_broken_scheduled_step(monkeypatch, therapist, patient):
    from apps.communications.management.commands import process_communications as command

    def broken():
        raise RuntimeError("falha inesperada")

    monkeypatch.setattr(command, "schedule_operational_automations", broken)
    monkeypatch.setattr(command, "bill_due_subscriptions", broken)
    sent = []

    class Recorder(CommunicationProvider):
        name = "grava"

        def send(self, communication, recipient):
            sent.append(communication.pk)
            from ..providers import ProviderResult

            return ProviderResult(status=Communication.Status.SENT, provider_message_id="ok")

    monkeypatch.setitem(PROVIDERS, Communication.Channel.EMAIL, Recorder())
    communication = _queue(therapist, patient, key="falha:worker")

    call_command("process_communications", "--once", "--automations-every", "60")

    assert sent == [communication.pk]
