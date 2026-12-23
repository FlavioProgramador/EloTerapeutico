"""Entrega de notificações por e-mail: envio único, falha, novas tentativas e isolamento."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from smtplib import SMTPServerDisconnected
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.core import mail
from django.core.mail.backends.locmem import EmailBackend
from django.utils import timezone

from apps.core.tests.celery_tasks import run_task
from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.users.models import User

from ..models import InAppNotification, NotificationDelivery
from ..tasks import run_scheduled_system_notifications, send_notification_delivery

pytestmark = pytest.mark.django_db

Channel = NotificationDelivery.Channel
Status = NotificationDelivery.Status


@pytest.fixture
def make_clinic():
    def build(slug: str) -> SimpleNamespace:
        therapist = User.objects.create_user(
            email=f"terapeuta.{slug}@example.test",
            full_name=f"Terapeuta {slug.title()}",
            password="SenhaFicticia2026!",
        )
        organization = Organization.objects.create(
            name=f"Clínica {slug.title()}",
            slug=f"clinica-{slug}",
            organization_type=Organization.Type.CLINIC,
            status=Organization.Status.ACTIVE,
            created_by=therapist,
        )
        OrganizationMembership.objects.create(
            organization=organization,
            user=therapist,
            role=OrganizationMembership.Role.THERAPIST,
            status=OrganizationMembership.Status.ACTIVE,
            is_default=True,
        )
        return SimpleNamespace(therapist=therapist, organization=organization)

    return build


@pytest.fixture
def clinic(make_clinic):
    return make_clinic("entrega")


def make_delivery(clinic, *, channel=Channel.EMAIL, title="Aviso fictício", **fields) -> NotificationDelivery:
    notification = InAppNotification.objects.create(
        organization=clinic.organization,
        owner=clinic.therapist,
        recipient=clinic.therapist,
        title=title,
        message="Há um item para revisar.",
        notification_type="system.test",
    )
    return NotificationDelivery.objects.create(notification=notification, channel=channel, **fields)


def test_email_goes_only_to_the_recipient(make_clinic, clinic):
    neighbour = make_clinic("vizinha")
    delivery = make_delivery(clinic)
    other = make_delivery(neighbour, title="Aviso da vizinha")

    run_task(send_notification_delivery, delivery.pk)

    delivery.refresh_from_db()
    other.refresh_from_db()
    [message] = mail.outbox
    assert message.to == [clinic.therapist.email]
    assert (message.cc, message.bcc) == ([], [])
    assert message.subject == "Aviso fictício"
    assert "Há um item para revisar." in message.body
    assert (delivery.status, delivery.attempt_count, delivery.provider) == (Status.SENT, 1, "django_email")
    assert delivery.sent_at is not None
    assert (other.status, other.attempt_count) == (Status.PENDING, 0)


def test_repeated_task_does_not_send_a_second_email(clinic):
    delivery = make_delivery(clinic)

    run_task(send_notification_delivery, delivery.pk)
    run_task(send_notification_delivery, delivery.pk)

    delivery.refresh_from_db()
    assert len(mail.outbox) == 1
    assert delivery.attempt_count == 1


@pytest.mark.parametrize("status", [Status.SENT, Status.DELIVERED, Status.SKIPPED])
def test_closed_delivery_is_not_sent(clinic, status):
    delivery = make_delivery(clinic, status=status)

    run_task(send_notification_delivery, delivery.pk)

    delivery.refresh_from_db()
    assert mail.outbox == []
    assert (delivery.status, delivery.attempt_count) == (status, 0)


def test_deleted_delivery_is_ignored():
    assert run_task(send_notification_delivery, 999_999) is None
    assert mail.outbox == []


@pytest.mark.parametrize("case", ["canal-sem-envio", "sem-email"])
def test_undeliverable_notification_is_skipped_with_a_reason(clinic, case):
    channel = Channel.EMAIL
    if case == "canal-sem-envio":
        channel = Channel.PUSH
    else:
        User.objects.filter(pk=clinic.therapist.pk).update(email="")
    delivery = make_delivery(clinic, channel=channel)

    run_task(send_notification_delivery, delivery.pk)

    delivery.refresh_from_db()
    assert mail.outbox == []
    assert delivery.status == Status.SKIPPED
    assert delivery.last_error
    assert delivery.sent_at is None


def test_temporary_failure_is_retried_and_sent_once(clinic):
    delivery = make_delivery(clinic)
    send = EmailBackend.send_messages
    outcomes = iter([SMTPServerDisconnected("conexão perdida"), None])

    def flaky(backend, messages):
        if failure := next(outcomes):
            raise failure
        return send(backend, messages)

    with patch.object(EmailBackend, "send_messages", flaky):
        run_task(send_notification_delivery, delivery.pk)

    delivery.refresh_from_db()
    assert len(mail.outbox) == 1
    assert (delivery.status, delivery.attempt_count) == (Status.SENT, 2)
    assert (delivery.last_error, delivery.next_retry_at, delivery.failed_at) == ("", None, None)


def test_permanent_failure_is_recorded_without_leaking_details(clinic):
    delivery = make_delivery(clinic)
    error = SMTPServerDisconnected(f"recusado: {clinic.therapist.email}")

    with (
        patch.object(EmailBackend, "send_messages", side_effect=error),
        pytest.raises(SMTPServerDisconnected),
    ):
        run_task(send_notification_delivery, delivery.pk)

    delivery.refresh_from_db()
    assert (delivery.status, delivery.attempt_count) == (Status.FAILED, 5)
    assert delivery.failed_at is not None
    assert delivery.next_retry_at is None
    assert delivery.sent_at is None
    assert clinic.therapist.email not in delivery.last_error


def test_unconfirmed_email_is_not_reported_as_sent(clinic):
    delivery = make_delivery(clinic)

    with (
        patch.object(EmailBackend, "send_messages", return_value=0),
        pytest.raises(RuntimeError, match="backend_email_not_confirmed"),
    ):
        run_task(send_notification_delivery, delivery.pk)

    delivery.refresh_from_db()
    assert (delivery.status, delivery.sent_at) == (Status.FAILED, None)


def test_daily_notices_run_twice_without_duplicates_or_cross_clinic_data(make_clinic, clinic):
    neighbour = make_clinic("vizinha")
    for owner, amount in ((clinic, "180.00"), (neighbour, "95.00")):
        patient = Patient.objects.create(
            organization=owner.organization, therapist=owner.therapist, full_name="Paciente Fictício"
        )
        FinancialTransaction.objects.create(
            organization=owner.organization,
            therapist=owner.therapist,
            patient=patient,
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            amount=Decimal(amount),
            payment_status=FinancialTransaction.PaymentStatus.PENDING,
            due_date=timezone.localdate() - timedelta(days=1),
        )

    run_task(run_scheduled_system_notifications)
    run_task(run_scheduled_system_notifications)

    for owner, amount in ((clinic, "180,00"), (neighbour, "95,00")):
        notice = InAppNotification.objects.get(
            organization=owner.organization, notification_type="financial.charge_overdue"
        )
        assert notice.recipient == owner.therapist
        assert amount in notice.message
        assert "Paciente Fictício" not in notice.message
