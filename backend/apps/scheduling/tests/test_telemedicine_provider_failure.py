"""Queda do provedor de vídeo ao criar a sala: a consulta não pode ficar trancada."""

from __future__ import annotations

import json
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone

from apps.scheduling.exceptions import (
    TelemedicineInvalidStateError,
    TelemedicineOutsideJoinWindowError,
    TelemedicineProviderUnavailableError,
)
from apps.scheduling.integrations.telemedicine import TelemedicineProviderError
from apps.scheduling.integrations.telemedicine.fake import FakeTelemedicineProvider
from apps.scheduling.integrations.telemedicine.types import ProviderRoom
from apps.scheduling.models import TelemedicineRoom
from apps.scheduling.selectors.telemedicine_metrics import get_telemedicine_operational_metrics
from apps.scheduling.services.telemedicine import (
    create_patient_invitation,
    issue_patient_join_credentials,
    issue_professional_join_credentials,
    process_telemedicine_webhook,
    record_telemedicine_consent,
)
from apps.scheduling.tasks.telemedicine import expire_stale_telemedicine_rooms

from .test_agenda_telemedicine import create_context, telemedicine_environment  # noqa: F401
from .test_telemedicine_join_window import _move_start

pytestmark = pytest.mark.django_db

Status = TelemedicineRoom.Status


@pytest.fixture
def room():
    *_, room = create_context(suffix="queda")
    return room


@pytest.fixture
def join(room):
    therapist = room.appointment.therapist
    _, raw_token, _ = create_patient_invitation(actor=therapist, room=room)
    record_telemedicine_consent(raw_token=raw_token, accepted=True)

    def _join(role: str) -> dict:
        if role == "patient":
            return issue_patient_join_credentials(raw_token=raw_token)
        current = TelemedicineRoom.objects.get(pk=room.pk)
        return issue_professional_join_credentials(actor=therapist, room=current)

    return _join


def provider_down(before_failing=None):
    def create_room(*args, **kwargs):
        if before_failing:
            before_failing()
        raise TelemedicineProviderError("fora do ar")

    return patch.object(FakeTelemedicineProvider, "create_room", side_effect=create_room)


def failed_rooms() -> int:
    return get_telemedicine_operational_metrics(TelemedicineRoom.objects.all())["rooms"]["failed"]


def finish(room) -> None:
    TelemedicineRoom.objects.get(pk=room.pk).revoke(status=Status.CANCELLED)


@pytest.mark.parametrize("role", ["professional", "patient"])
def test_join_works_again_after_the_provider_recovers(room, join, role):
    with provider_down(), pytest.raises(TelemedicineProviderUnavailableError):
        join(role)

    room.refresh_from_db()
    assert room.is_accessible
    assert room.ended_at is None
    assert room.failure_code == "provider_room_create_failed"
    assert room.invitations.get().is_valid
    assert failed_rooms() == 1

    assert join(role)["role"] == role

    room.refresh_from_db()
    assert room.provider_room_sid
    assert room.failure_code == ""
    assert failed_rooms() == 0


def test_failure_does_not_overwrite_a_room_closed_meanwhile(room, join):
    with provider_down(before_failing=lambda: finish(room)), pytest.raises(TelemedicineProviderUnavailableError):
        join("professional")

    room.refresh_from_db()
    assert (room.status, room.failure_code) == (Status.CANCELLED, "")
    with pytest.raises(TelemedicineInvalidStateError):
        join("professional")


def test_room_closed_during_creation_gives_no_access(room, join):
    def create_room(*args, **kwargs):
        finish(room)
        return ProviderRoom(name=room.provider_room_name, sid="RM_tardia")

    with (
        patch.object(FakeTelemedicineProvider, "create_room", side_effect=create_room),
        patch.object(FakeTelemedicineProvider, "close_room") as close_room,
        pytest.raises(TelemedicineInvalidStateError),
    ):
        join("professional")

    close_room.assert_called_once_with(room_name=room.provider_room_name)
    room.refresh_from_db()
    assert (room.status, room.provider_room_sid) == (Status.CANCELLED, "")


@pytest.mark.parametrize("status", [Status.FINISHED, Status.CANCELLED, Status.EXPIRED, Status.NO_SHOW])
def test_closed_room_is_not_recreated(room, join, status):
    TelemedicineRoom.objects.filter(pk=room.pk).update(status=status, revoked_at=timezone.now())

    with (
        patch.object(FakeTelemedicineProvider, "create_room") as create_room,
        pytest.raises(TelemedicineInvalidStateError),
    ):
        join("professional")

    create_room.assert_not_called()


def test_late_success_notice_clears_the_failure(room, join):
    """O provedor criou a sala, mas a resposta se perdeu: o aviso dele resolve a falha."""

    with provider_down(), pytest.raises(TelemedicineProviderUnavailableError):
        join("professional")

    event = {"id": "EV_1", "event": "room_started", "room_name": room.provider_room_name, "room_sid": "RM_1"}
    process_telemedicine_webhook(raw_body=json.dumps(event), authorization="ficticia")

    room.refresh_from_db()
    assert (room.provider_room_sid, room.failure_code) == ("RM_1", "")


@pytest.mark.parametrize("event_type", ["room_started", "participant_joined"])
def test_late_notice_of_the_previous_room_does_not_clear_the_failure(room, join, event_type):
    def notify(event: str, *, minutes: int) -> None:
        body = {
            "id": f"EV_{event}",
            "event": event,
            "room_name": room.provider_room_name,
            "room_sid": "RM_antiga",
            "occurred_at": (timezone.now() + timedelta(minutes=minutes)).isoformat(),
            "participant_identity": f"telemed:{room.public_id.hex}:professional:1",
        }
        process_telemedicine_webhook(raw_body=json.dumps(body), authorization="ficticia")

    notify("room_finished", minutes=-1)
    with provider_down(), pytest.raises(TelemedicineProviderUnavailableError):
        join("professional")

    notify(event_type, minutes=-5)

    room.refresh_from_db()
    assert (room.provider_room_sid, room.failure_code) == ("", "provider_room_create_failed")


# Não comparecimento -------------------------------------------------------


def test_outage_until_the_deadline_is_not_a_patient_no_show(room, join):
    with provider_down(), pytest.raises(TelemedicineProviderUnavailableError):
        join("patient")
    _move_start(room.appointment, minutes_from_now=-16)

    expire_stale_telemedicine_rooms.run()
    room.refresh_from_db()
    assert room.status == Status.AVAILABLE
    # O prazo do paciente não muda por causa da falha.
    with pytest.raises(TelemedicineOutsideJoinWindowError):
        join("patient")

    # O profissional ainda entra, e a volta do serviço não vira falta do paciente.
    assert join("professional")["role"] == "professional"
    expire_stale_telemedicine_rooms.run()
    room.refresh_from_db()
    assert room.status == Status.WAITING

    TelemedicineRoom.objects.filter(pk=room.pk).update(expires_at=timezone.now())
    expire_stale_telemedicine_rooms.run()
    room.refresh_from_db()
    assert room.status == Status.EXPIRED


def test_absent_patient_is_a_no_show_when_the_failure_was_solved_in_time(room, join):
    with provider_down(), pytest.raises(TelemedicineProviderUnavailableError):
        join("professional")
    join("professional")
    _move_start(room.appointment, minutes_from_now=-16)

    expire_stale_telemedicine_rooms.run()

    room.refresh_from_db()
    assert room.status == Status.NO_SHOW
