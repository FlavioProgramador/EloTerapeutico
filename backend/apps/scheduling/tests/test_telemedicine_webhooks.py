"""Webhook do LiveKit de ponta a ponta: assinatura, repetição, presença e isolamento."""

from __future__ import annotations

import json
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.db import OperationalError
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from apps.scheduling.integrations.telemedicine.livekit import LiveKitTelemedicineProvider
from apps.scheduling.integrations.telemedicine.types import ProviderRoom
from apps.scheduling.models import (
    Appointment,
    TelemedicineInvitation,
    TelemedicineParticipantSession,
    TelemedicineRoom,
    TelemedicineWebhookEvent,
)
from apps.scheduling.services.telemedicine import issue_professional_join_credentials
from apps.scheduling.tasks.telemedicine import expire_stale_telemedicine_rooms

from .livekit_signing import OTHER_SECRET, configure_livekit, sign
from .test_agenda_telemedicine import create_context

pytestmark = pytest.mark.django_db

Status = TelemedicineRoom.Status


@pytest.fixture(autouse=True)
def livekit(monkeypatch):
    configure_livekit(monkeypatch)


@pytest.fixture
def room():
    *_, room = create_context(suffix="avisos")
    TelemedicineInvitation.objects.create(
        organization=room.organization, room=room, token_hash="a" * 64, expires_at=room.expires_at
    )
    return room


def identity(room, role: str, nonce: str = "1") -> str:
    return f"telemed:{room.public_id.hex}:{role}:{nonce}"


def body_for(event: str, room, *, event_id: str, role: str | None = None, who: str | None = None, minutes: int = 0, **participant) -> str:
    payload: dict = {
        "id": event_id,
        "event": event,
        "createdAt": str(int((timezone.now() + timedelta(minutes=minutes)).timestamp())),
        "room": {"name": room if isinstance(room, str) else room.provider_room_name, "sid": "RM_ficticia"},
    }
    if role or who:
        payload["participant"] = {"identity": who or identity(room, role), "sid": "PA_1", **participant}
    return json.dumps(payload)


def post(body: str | bytes, authorization: str | None = None):
    signature = sign(body) if authorization is None else authorization
    return APIClient(raise_request_exception=False).post(
        reverse("livekit-webhook"),
        data=body,
        content_type="application/webhook+json",
        headers={"Authorization": signature},
    )


def send(event: str, room, **kwargs):
    kwargs.setdefault("event_id", f"EV_{TelemedicineWebhookEvent.objects.count() + 1}")
    return post(body_for(event, room, **kwargs))


def snapshot(room) -> dict:
    return TelemedicineRoom.objects.filter(pk=room.pk).values().get()


def move_end(room, *, minutes_ago: int) -> None:
    end = timezone.now() - timedelta(minutes=minutes_ago)
    Appointment.objects.filter(pk=room.appointment_id).update(start_time=end - timedelta(minutes=50), end_time=end)


# Assinatura ---------------------------------------------------------------


@pytest.mark.parametrize("case", ["sem-assinatura", "outro-segredo", "corpo-alterado"])
def test_invalid_signature_changes_nothing(room, case):
    body = body_for("room_finished", room, event_id="EV_1")
    authorization = {
        "sem-assinatura": "",
        "outro-segredo": sign(body, secret=OTHER_SECRET),
        "corpo-alterado": sign(body + " "),
    }[case]
    before = snapshot(room)

    response = post(body, authorization)

    assert response.status_code == 401
    assert snapshot(room) == before
    assert not TelemedicineWebhookEvent.objects.exists()
    assert room.invitations.filter(revoked_at__isnull=True).exists()


def test_body_that_is_not_text_is_refused(room):
    response = post(b"\xff\xfe\x00", sign("{}"))

    assert response.status_code == 401
    assert not TelemedicineWebhookEvent.objects.exists()


def test_nothing_is_accepted_while_livekit_is_not_configured(monkeypatch, room):
    before = snapshot(room)
    body = body_for("room_finished", room, event_id="EV_1")
    monkeypatch.delenv("LIVEKIT_API_SECRET")

    assert post(body).status_code >= 400
    assert snapshot(room) == before
    assert not TelemedicineWebhookEvent.objects.exists()


# Presença -----------------------------------------------------------------


def test_presence_follows_who_is_in_the_room(room):
    send("participant_joined", room, role="patient")
    room.refresh_from_db()
    assert room.status == Status.WAITING
    assert room.patient_joined_at is not None
    assert room.professional_joined_at is None
    assert room.provider_room_sid == "RM_ficticia"

    send("participant_joined", room, role="professional")
    room.refresh_from_db()
    assert room.status == Status.IN_PROGRESS
    assert room.professional_joined_at is not None
    assert room.started_at is not None
    first_join, started_at = room.patient_joined_at, room.started_at

    send("participant_left", room, role="patient", disconnectReason="CLIENT_INITIATED")
    room.refresh_from_db()
    session = room.participant_sessions.get(role="patient")
    assert room.status == Status.WAITING
    assert room.last_participant_left_at is not None
    assert session.left_at is not None
    assert (session.disconnect_reason, session.connection_aborted) == ("CLIENT_INITIATED", False)

    send("participant_joined", room, role="patient", sid="PA_2", minutes=5)
    room.refresh_from_db()
    session.refresh_from_db()
    assert room.status == Status.IN_PROGRESS
    assert (room.patient_joined_at, room.started_at) == (first_join, started_at)
    assert (session.left_at, session.disconnect_reason, session.provider_participant_sid) == (None, "", "PA_2")
    assert room.participant_sessions.count() == 2


def test_dropped_connection_is_told_apart_from_a_normal_exit(room):
    send("participant_joined", room, role="patient")

    send("participant_connection_aborted", room, role="patient", disconnectReason="CONNECTION_TIMEOUT")

    session = room.participant_sessions.get()
    assert session.left_at is not None
    assert (session.connection_aborted, session.disconnect_reason) == (True, "CONNECTION_TIMEOUT")


@pytest.mark.parametrize("who", ["EG_gravador", "telemed:x:patient", "telemed:x:admin:1", "outro:x:patient:1"])
def test_unknown_participant_does_not_count_as_present(room, who):
    assert send("participant_joined", room, who=who).status_code == 200

    room.refresh_from_db()
    assert room.status == Status.AVAILABLE
    assert (room.patient_joined_at, room.professional_joined_at) == (None, None)
    assert not room.participant_sessions.exists()


def test_exit_of_someone_never_seen_does_not_close_other_sessions(room):
    send("participant_joined", room, role="patient")

    assert send("participant_left", room, who=identity(room, "patient", "2")).status_code == 200

    assert room.participant_sessions.get().left_at is None


# Ciclo da sala ------------------------------------------------------------


def test_started_room_becomes_available(room):
    TelemedicineRoom.objects.filter(pk=room.pk).update(status=Status.PENDING)

    send("room_started", room)

    room.refresh_from_db()
    assert (room.status, room.provider_room_sid) == (Status.AVAILABLE, "RM_ficticia")


def test_finished_room_revokes_access_and_is_not_reopened_by_late_events(room):
    send("participant_joined", room, role="patient")
    move_end(room, minutes_ago=31)
    send("room_finished", room)
    room.refresh_from_db()
    assert room.status == Status.FINISHED
    assert room.ended_at is not None
    assert room.revoked_at is not None
    assert not room.invitations.filter(revoked_at__isnull=True).exists()

    # Aceitos com 200: um erro faria o LiveKit reenviar o mesmo aviso.
    assert send("participant_joined", room, role="professional").status_code == 200
    assert send("room_started", room).status_code == 200

    room.refresh_from_db()
    assert room.status == Status.FINISHED
    assert not room.is_accessible


def test_finish_event_keeps_an_earlier_outcome(room):
    revoked_at = timezone.now() - timedelta(minutes=10)
    TelemedicineRoom.objects.filter(pk=room.pk).update(status=Status.CANCELLED, revoked_at=revoked_at)

    assert send("room_finished", room).status_code == 200

    room.refresh_from_db()
    assert (room.status, room.revoked_at) == (Status.CANCELLED, revoked_at)


def test_finish_event_of_a_room_nobody_entered_is_recorded(room):
    response = send("room_finished", room)

    assert response.status_code == 200
    assert TelemedicineWebhookEvent.objects.get().processed_at is not None


def test_professional_leaving_early_keeps_the_patient_link_valid(room):
    """O profissional testa a sala antes do horário e sai; o paciente chega na hora."""

    assert room.appointment.start_time > timezone.now()
    send("participant_joined", room, role="professional")
    send("participant_left", room, role="professional")
    send("room_finished", room)

    assert room.invitations.get().is_valid


def test_empty_room_can_be_reentered_and_is_recreated(room):
    """Os dois caem no meio da consulta e o provedor fecha a sala antes de voltarem."""

    send("participant_joined", room, role="professional")
    send("participant_joined", room, role="patient")
    # Os avisos de saída se perdem: só chega o fechamento.
    send("room_finished", room)

    room.refresh_from_db()
    assert (room.status, room.provider_room_sid) == (Status.WAITING, "")
    assert room.is_accessible
    assert room.last_participant_left_at is not None
    assert not room.participant_sessions.filter(left_at__isnull=True).exists()

    # Uma saída atrasada não pode fazer a sala fechada parecer aberta.
    send("participant_left", room, role="patient")
    room.refresh_from_db()
    assert room.provider_room_sid == ""

    with patch.object(
        LiveKitTelemedicineProvider, "create_room", return_value=ProviderRoom(name=room.provider_room_name, sid="RM_nova")
    ) as create_room:
        issue_professional_join_credentials(actor=room.appointment.therapist, room=room)
    create_room.assert_called_once()
    room.refresh_from_db()
    assert room.provider_room_sid == "RM_nova"

    # O fechamento da sala antiga, atrasado, não derruba a nova.
    assert send("room_finished", room).status_code == 200
    room.refresh_from_db()
    assert room.provider_room_sid == "RM_nova"


@pytest.mark.parametrize("current_sid", ["", "RM_nova"])
@pytest.mark.parametrize("event", ["room_started", "participant_joined"])
def test_late_event_of_a_closed_room_does_not_bring_its_id_back(room, event, current_sid):
    send("room_finished", room)
    TelemedicineRoom.objects.filter(pk=room.pk).update(provider_room_sid=current_sid)

    role = "patient" if event == "participant_joined" else None
    assert send(event, room, role=role, minutes=-5).status_code == 200

    room.refresh_from_db()
    assert room.provider_room_sid == current_sid


def test_new_room_is_recognised_when_the_old_closing_notice_was_lost(room):
    TelemedicineRoom.objects.filter(pk=room.pk).update(provider_room_sid="RM_antiga")

    send("participant_joined", room, role="patient")
    room.refresh_from_db()
    assert room.provider_room_sid == "RM_ficticia"

    send("room_finished", room)
    room.refresh_from_db()
    assert room.provider_room_sid == ""


@pytest.mark.parametrize("status", [Status.FINISHED, Status.CANCELLED, Status.NO_SHOW])
def test_finish_event_does_not_reopen_a_closed_room(room, status):
    TelemedicineRoom.objects.filter(pk=room.pk).update(status=status, revoked_at=timezone.now())

    assert send("room_finished", room).status_code == 200

    room.refresh_from_db()
    assert room.status == status
    assert not room.is_accessible
    assert not room.invitations.filter(revoked_at__isnull=True).exists()


def test_room_that_emptied_is_finished_when_the_window_closes(room):
    send("participant_joined", room, role="patient")
    send("room_finished", room)
    room.refresh_from_db()
    left_at = room.last_participant_left_at

    move_end(room, minutes_ago=29)
    assert expire_stale_telemedicine_rooms.run() == 0
    room.refresh_from_db()
    assert room.is_accessible

    move_end(room, minutes_ago=31)
    assert expire_stale_telemedicine_rooms.run() == 1
    room.refresh_from_db()
    assert (room.status, room.ended_at) == (Status.FINISHED, left_at)
    assert not room.invitations.filter(revoked_at__isnull=True).exists()


def test_ongoing_call_is_not_finished_by_the_periodic_task(room):
    send("participant_joined", room, role="patient")
    move_end(room, minutes_ago=31)

    assert expire_stale_telemedicine_rooms.run() == 0

    room.refresh_from_db()
    assert room.status == Status.WAITING


# Repetição, falha e isolamento --------------------------------------------


def test_repeated_event_changes_nothing(room):
    leave = body_for("participant_left", room, event_id="EV_saida", role="patient")
    send("participant_joined", room, role="patient")
    assert post(leave).data["processed"] is True
    send("participant_joined", room, role="patient")
    before = snapshot(room)

    # O reenvio da saída antiga não pode tirar da sala quem já voltou.
    response = post(leave)

    assert response.status_code == 200
    assert response.data["processed"] is False
    assert snapshot(room) == before
    assert room.participant_sessions.get().left_at is None
    assert TelemedicineWebhookEvent.objects.filter(provider_event_id="EV_saida").count() == 1


def test_event_is_processed_on_redelivery_after_a_database_failure(room):
    body = body_for("participant_joined", room, event_id="EV_1", role="patient")

    with patch.object(TelemedicineRoom, "save", side_effect=OperationalError("banco fora do ar")):
        assert post(body).status_code >= 500
    assert not TelemedicineWebhookEvent.objects.exists()
    assert not TelemedicineParticipantSession.objects.exists()

    assert post(body).data["processed"] is True
    room.refresh_from_db()
    assert room.status == Status.WAITING


def test_event_of_one_clinic_does_not_touch_another(room):
    *_, neighbour = create_context(suffix="vizinha")
    before = snapshot(neighbour)

    send("participant_joined", room, role="patient")
    send("room_finished", room)

    assert snapshot(neighbour) == before
    session = TelemedicineParticipantSession.objects.get()
    assert (session.room, session.organization) == (room, room.organization)
    assert set(TelemedicineWebhookEvent.objects.values_list("room", flat=True)) == {room.pk}


def test_event_of_an_unknown_room_is_recorded_without_effects(room):
    before = snapshot(room)

    response = send("room_finished", "tm_desconhecida")

    event = TelemedicineWebhookEvent.objects.get()
    assert response.data == {"accepted": True, "processed": True, "event_id": event.pk}
    assert event.room is None
    assert event.processing_error == "Sala não encontrada."
    assert snapshot(room) == before
