"""Prazo de entrada na teleconsulta e "Paciente não compareceu"."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.scheduling.exceptions import (
    TelemedicineInvalidStateError,
    TelemedicineOutsideJoinWindowError,
)
from apps.scheduling.models import Appointment, TelemedicineRoom
from apps.scheduling.services.telemedicine import (
    create_patient_invitation,
    issue_patient_join_credentials,
    record_telemedicine_consent,
)
from apps.scheduling.services.telemedicine_rooms import (
    mark_telemedicine_no_shows,
    validate_room_availability,
)
from apps.scheduling.tasks.telemedicine import expire_stale_telemedicine_rooms

from .test_agenda_telemedicine import (  # noqa: F401
    authenticated_client,
    create_context,
    telemedicine_environment,
)

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def late_entry(monkeypatch):
    monkeypatch.setenv("TELEMEDICINE_LATE_ENTRY_MINUTES", "15")


def _move_start(appointment, *, minutes_from_now: int):
    start = timezone.now() + timedelta(minutes=minutes_from_now)
    Appointment.objects.filter(pk=appointment.pk).update(start_time=start, end_time=start + timedelta(minutes=50))
    appointment.refresh_from_db()


def _patient_ready(therapist, room):
    _, raw_token, _ = create_patient_invitation(actor=therapist, room=room)
    record_telemedicine_consent(raw_token=raw_token, accepted=True)
    return raw_token


def test_room_does_not_open_long_before_and_says_when():
    _, _, _, appointment, room = create_context(suffix="cedo")
    _move_start(appointment, minutes_from_now=60 * 20)

    with pytest.raises(TelemedicineOutsideJoinWindowError, match="A sala abre em"):
        validate_room_availability(room=TelemedicineRoom.objects.get(pk=room.pk), require_join_window=True)


def test_patient_can_enter_within_fifteen_minutes_after_start():
    therapist, _, _, appointment, room = create_context(suffix="no-prazo")
    raw_token = _patient_ready(therapist, room)
    _move_start(appointment, minutes_from_now=-10)

    credentials = issue_patient_join_credentials(raw_token=raw_token)

    assert credentials["role"] == "patient"


def test_late_patient_is_blocked_and_room_becomes_no_show():
    therapist, _, _, appointment, room = create_context(suffix="atrasado")
    raw_token = _patient_ready(therapist, room)
    _move_start(appointment, minutes_from_now=-16)

    with pytest.raises(TelemedicineInvalidStateError, match="não compareceu"):
        issue_patient_join_credentials(raw_token=raw_token)

    room.refresh_from_db()
    assert room.status == TelemedicineRoom.Status.NO_SHOW
    assert room.revoked_at is not None
    assert not room.invitations.filter(revoked_at__isnull=True).exists()
    # A consulta não vira falta sozinha: isso é decisão do profissional.
    appointment.refresh_from_db()
    assert appointment.status == Appointment.Status.CONFIRMED


def test_patient_who_already_joined_can_reconnect_after_deadline():
    therapist, _, _, appointment, room = create_context(suffix="reconecta")
    raw_token = _patient_ready(therapist, room)
    TelemedicineRoom.objects.filter(pk=room.pk).update(patient_joined_at=timezone.now())
    _move_start(appointment, minutes_from_now=-30)

    credentials = issue_patient_join_credentials(raw_token=raw_token)

    assert credentials["role"] == "patient"
    room.refresh_from_db()
    assert room.status != TelemedicineRoom.Status.NO_SHOW


def test_periodic_task_and_panel_mark_no_shows():
    therapist, organization, _, appointment, room = create_context(suffix="tarefa")
    _move_start(appointment, minutes_from_now=-20)

    assert expire_stale_telemedicine_rooms.run() >= 1
    room.refresh_from_db()
    assert room.status == TelemedicineRoom.Status.NO_SHOW

    _, organization2, _, appointment2, room2 = create_context(suffix="painel")
    _move_start(appointment2, minutes_from_now=-20)
    client = authenticated_client(therapist=room2.appointment.therapist, organization=organization2)
    response = client.get("/api/v1/scheduling/telemedicine/")
    assert response.status_code == 200
    item = next(row for row in response.json()["results"] if row["id"] == room2.pk)
    assert item["status"] == "no_show"
    assert item["patient_entry_closes_at"]
    assert item["join_opens_at"]
    assert mark_telemedicine_no_shows() == 0
