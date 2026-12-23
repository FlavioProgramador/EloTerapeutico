"""Horário de silêncio dos e-mails de notificação: adiamento, despacho e entregas antigas."""

from __future__ import annotations

from datetime import datetime, time, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.conf import settings
from django.core import mail

from apps.organizations.models import Organization, OrganizationMembership
from apps.users.models import User

from ..models import InAppNotification, NotificationDelivery, NotificationPreference
from ..services.notifications import create_notification, quiet_hours_end_at
from ..tasks import dispatch_due_notifications, send_notification_delivery

pytestmark = pytest.mark.django_db

Status = NotificationDelivery.Status
SAO_PAULO = ZoneInfo("America/Sao_Paulo")
MANAUS = ZoneInfo("America/Manaus")
NEW_YORK = ZoneInfo("America/New_York")
NIGHT = datetime(2026, 3, 10, 23, 0, tzinfo=SAO_PAULO)
MORNING = datetime(2026, 3, 11, 7, 0, tzinfo=SAO_PAULO)
PUBLISH = "apps.communications.tasks.send_notification_delivery.apply_async"


@pytest.fixture
def therapist():
    user = User.objects.create_user(
        email="terapeuta.silencio@example.test",
        full_name="Terapeuta Fictício",
        password="SenhaFicticia2026!",
    )
    organization = Organization.objects.create(
        name="Clínica Silêncio",
        slug="clinica-silencio",
        organization_type=Organization.Type.CLINIC,
        status=Organization.Status.ACTIVE,
        created_by=user,
    )
    OrganizationMembership.objects.create(
        organization=organization,
        user=user,
        role=OrganizationMembership.Role.THERAPIST,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    set_preference(user)
    return user


def set_preference(user, **changes) -> NotificationPreference:
    values = {
        "email_enabled": True,
        "quiet_hours_enabled": True,
        "quiet_hours_start": time(22, 0),
        "quiet_hours_end": time(7, 0),
        "timezone": "America/Sao_Paulo",
        **changes,
    }
    preference, _ = NotificationPreference.objects.update_or_create(user=user, defaults=values)
    return preference


@pytest.fixture
def at():
    """Fixa o relógio do Django no instante informado."""

    def freeze(moment: datetime):
        return patch("django.utils.timezone.now", return_value=moment.astimezone(ZoneInfo("UTC")))

    return freeze


@pytest.fixture
def notify(therapist, at, django_capture_on_commit_callbacks):
    def create(moment: datetime, **options) -> NotificationDelivery:
        with at(moment), django_capture_on_commit_callbacks(execute=True):
            notification = create_notification(
                owner=therapist,
                recipient=therapist,
                title="Aviso fictício",
                message="Há um item para revisar.",
                event_type="system.test",
                **options,
            )
        return notification.deliveries.get(channel=NotificationDelivery.Channel.EMAIL)

    return create


@pytest.fixture
def dispatch(at):
    def run(moment: datetime) -> int:
        with at(moment):
            return dispatch_due_notifications.run()

    return run


# Cálculo do fim do silêncio ------------------------------------------------


@pytest.mark.parametrize(
    ("start", "end", "now", "expected"),
    [
        pytest.param(time(22), time(7), NIGHT, MORNING, id="antes-da-meia-noite"),
        pytest.param(time(22), time(7), MORNING - timedelta(hours=6), MORNING, id="depois-da-meia-noite"),
        pytest.param(time(22), time(7), NIGHT - timedelta(hours=1), MORNING, id="inicio-incluso"),
        pytest.param(time(22), time(7), MORNING, None, id="fim-nao-incluso"),
        pytest.param(time(22), time(7), MORNING + timedelta(hours=5), None, id="fora"),
        pytest.param(time(6), time(9), MORNING, MORNING + timedelta(hours=2), id="mesmo-dia"),
        pytest.param(time(8), time(9), MORNING, None, id="mesmo-dia-fora"),
        pytest.param(time(7), time(7), MORNING, None, id="intervalo-vazio"),
    ],
)
def test_quiet_hours_end(start, end, now, expected):
    preference = NotificationPreference(
        quiet_hours_enabled=True, quiet_hours_start=start, quiet_hours_end=end, timezone="America/Sao_Paulo"
    )

    assert quiet_hours_end_at(preference, now) == expected


def test_quiet_hours_end_accounts_for_daylight_saving():
    preference = NotificationPreference(
        quiet_hours_enabled=True, quiet_hours_start=time(22), quiet_hours_end=time(7), timezone="America/New_York"
    )
    before_change = datetime(2026, 3, 7, 23, 0, tzinfo=NEW_YORK)

    end = quiet_hours_end_at(preference, before_change)

    # A noite da mudança tem uma hora a menos: 07:00 em UTC-4, não em UTC-5.
    assert end == datetime(2026, 3, 8, 11, 0, tzinfo=ZoneInfo("UTC"))


def test_silence_covers_the_repeated_hour_when_daylight_saving_ends():
    preference = NotificationPreference(
        quiet_hours_enabled=True, quiet_hours_start=time(1, 30), quiet_hours_end=time(2, 30), timezone="America/New_York"
    )
    # Às 02:00 o relógio volta para 01:00: 05:45 UTC é 01:45 e 06:15 UTC é 01:15.
    day = datetime(2026, 11, 1, tzinfo=ZoneInfo("UTC"))
    end = day.replace(hour=7, minute=30)

    assert quiet_hours_end_at(preference, day.replace(hour=5, minute=15)) is None
    assert quiet_hours_end_at(preference, day.replace(hour=5, minute=45)) == end
    assert quiet_hours_end_at(preference, day.replace(hour=6, minute=15)) == end
    assert quiet_hours_end_at(preference, end) is None


def test_invalid_timezone_falls_back_to_the_server_timezone():
    preference = NotificationPreference(
        quiet_hours_enabled=True, quiet_hours_start=time(22), quiet_hours_end=time(7), timezone="Fuso/Inexistente"
    )

    assert settings.TIME_ZONE == "America/Sao_Paulo"
    assert quiet_hours_end_at(preference, NIGHT) == MORNING


# Criação e despacho --------------------------------------------------------


def test_email_created_overnight_leaves_when_silence_ends(notify, dispatch):
    delivery = notify(NIGHT)

    assert mail.outbox == []
    assert (delivery.status, delivery.scheduled_at) == (Status.PENDING, MORNING)
    assert dispatch(NIGHT + timedelta(hours=2)) == 0
    assert dispatch(MORNING - timedelta(seconds=1)) == 0
    assert mail.outbox == []

    assert dispatch(MORNING) == 1

    delivery.refresh_from_db()
    assert len(mail.outbox) == 1
    assert (delivery.status, delivery.sent_at) == (Status.SENT, MORNING)


def test_silence_follows_the_user_timezone(therapist, notify):
    set_preference(therapist, timezone="America/Manaus")

    # 22:30 em São Paulo ainda são 21:30 em Manaus.
    sent = notify(datetime(2026, 3, 10, 22, 30, tzinfo=SAO_PAULO))
    # 07:30 em São Paulo ainda são 06:30 em Manaus.
    held = notify(datetime(2026, 3, 11, 7, 30, tzinfo=SAO_PAULO))

    assert sent.status == Status.SENT
    assert held.status == Status.PENDING
    assert held.scheduled_at == datetime(2026, 3, 11, 7, 0, tzinfo=MANAUS)


def test_repeated_dispatch_and_task_send_one_email(notify, dispatch, at):
    delivery = notify(NIGHT)

    with patch(PUBLISH) as publish:
        assert dispatch(MORNING) == 1
        assert dispatch(MORNING + timedelta(minutes=1)) == 0
    publish.assert_called_once_with(args=[delivery.pk], queue="communications")

    with at(MORNING + timedelta(minutes=2)):
        send_notification_delivery.run(delivery.pk)
        send_notification_delivery.run(delivery.pk)
    assert dispatch(MORNING + timedelta(hours=1)) == 0
    assert len(mail.outbox) == 1


def test_task_does_not_send_while_another_one_is_processing(notify):
    delivery = notify(NIGHT)
    NotificationDelivery.objects.filter(pk=delivery.pk).update(status=Status.PROCESSING)

    send_notification_delivery.run(delivery.pk)

    delivery.refresh_from_db()
    assert mail.outbox == []
    assert (delivery.status, delivery.attempt_count) == (Status.PROCESSING, 0)


def test_published_delivery_is_not_republished_while_it_waits_for_the_worker(notify, dispatch):
    noon = MORNING + timedelta(hours=5)
    with patch(PUBLISH) as publish:
        notify(noon)
        assert dispatch(noon + timedelta(minutes=1)) == 0
        publish.assert_called_once()

        # Depois da tolerância a mensagem é dada como perdida.
        assert dispatch(noon + timedelta(minutes=16)) == 1
        assert publish.call_count == 2


def test_pending_retry_belongs_to_celery(notify, dispatch):
    delivery = notify(NIGHT)
    NotificationDelivery.objects.filter(pk=delivery.pk).update(
        attempt_count=1, scheduled_at=MORNING, next_retry_at=MORNING + timedelta(minutes=2)
    )

    assert dispatch(MORNING + timedelta(minutes=3)) == 0
    assert mail.outbox == []


def test_delivery_interrupted_during_processing_is_recovered(notify, dispatch):
    delivery = notify(NIGHT)
    NotificationDelivery.objects.filter(pk=delivery.pk).update(status=Status.PROCESSING, updated_at=MORNING)

    assert dispatch(MORNING + timedelta(minutes=5)) == 0
    assert dispatch(MORNING + timedelta(minutes=16)) == 1

    delivery.refresh_from_db()
    assert delivery.status == Status.SENT
    assert len(mail.outbox) == 1


def test_broker_failure_keeps_the_delivery_for_the_next_run(notify, dispatch):
    notify(NIGHT)
    notify(NIGHT)

    with patch(PUBLISH, side_effect=[ConnectionError("fila indisponível"), None]):
        assert dispatch(MORNING) == 1

    assert dispatch(MORNING + timedelta(minutes=1)) == 1
    assert len(mail.outbox) == 1


# Mudança de preferência durante a espera -----------------------------------


def test_extended_silence_postpones_the_delivery(therapist, notify, dispatch):
    delivery = notify(NIGHT)
    set_preference(therapist, quiet_hours_end=time(9, 0))

    assert dispatch(MORNING) == 0

    delivery.refresh_from_db()
    assert mail.outbox == []
    assert (delivery.status, delivery.scheduled_at) == (Status.PENDING, MORNING + timedelta(hours=2))
    assert dispatch(MORNING + timedelta(hours=2)) == 1
    assert len(mail.outbox) == 1


def test_email_disabled_during_the_silence_is_respected(therapist, notify, dispatch):
    delivery = notify(NIGHT)
    set_preference(therapist, email_enabled=False)

    assert dispatch(MORNING) == 0

    delivery.refresh_from_db()
    assert mail.outbox == []
    assert delivery.status == Status.SKIPPED
    assert delivery.last_error


def test_notification_that_expired_during_the_silence_is_not_sent(notify, dispatch):
    delivery = notify(NIGHT, expires_at=NIGHT + timedelta(hours=1))

    assert dispatch(MORNING) == 0

    delivery.refresh_from_db()
    assert mail.outbox == []
    assert delivery.status == Status.SKIPPED


# Entregas presas antes da correção -----------------------------------------


def make_stuck_delivery(therapist, moment: datetime) -> NotificationDelivery:
    """Reproduz o registro que o código antigo deixava: agendado para a hora da criação."""

    notification = InAppNotification.objects.create(
        organization=therapist.organization_memberships.get().organization,
        owner=therapist,
        recipient=therapist,
        title="Aviso antigo",
        message="Há um item para revisar.",
        notification_type="system.test",
    )
    return NotificationDelivery.objects.create(
        notification=notification,
        channel=NotificationDelivery.Channel.EMAIL,
        provider="django_email",
        scheduled_at=moment,
    )


def test_old_stuck_deliveries_are_closed_without_sending(therapist, dispatch, settings):
    settings.COMMUNICATIONS_BATCH_SIZE = 1
    old = [make_stuck_delivery(therapist, MORNING - timedelta(days=days)) for days in (1, 30, 90)]
    recent = make_stuck_delivery(therapist, NIGHT)

    assert dispatch(MORNING) == 1

    recent.refresh_from_db()
    assert len(mail.outbox) == 1
    assert recent.status == Status.SENT
    for delivery in old:
        delivery.refresh_from_db()
        assert delivery.status == Status.SKIPPED
        assert delivery.last_error
        assert (delivery.sent_at, delivery.attempt_count) == (None, 0)


def test_recent_stuck_delivery_still_waits_for_the_silence(therapist, dispatch):
    delivery = make_stuck_delivery(therapist, NIGHT)

    assert dispatch(NIGHT + timedelta(hours=1)) == 0

    delivery.refresh_from_db()
    assert mail.outbox == []
    assert (delivery.status, delivery.scheduled_at) == (Status.PENDING, MORNING)


def test_dispatch_is_scheduled():
    assert "apps.communications.tasks.dispatch_due_notifications" in {
        entry["task"] for entry in settings.CELERY_BEAT_SCHEDULE.values()
    }
