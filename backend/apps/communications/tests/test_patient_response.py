# ruff: noqa: F811 - a fixture "clinic" vem do módulo de notificações e é usada como parâmetro.
"""Resposta do paciente pelo link do lembrete: confirmar, avisar que não vai, remarcar."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.models import PublicCommunicationActionToken
from apps.communications.tests.test_system_notifications import (  # noqa: F401 - fixture
    clinic,
    make_appointment,
    notifications_of,
)
from apps.scheduling.models import Appointment

pytestmark = pytest.mark.django_db


def _issue(clinic, appointment, purpose=PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT):
    _, raw = PublicCommunicationActionToken.issue(
        owner=clinic["therapist"],
        patient=clinic["patient"],
        appointment=appointment,
        purpose=purpose,
        ttl_hours=72,
    )
    return raw


def _url(raw, action=""):
    return f"/api/v1/public/communications/actions/{raw}/" + (f"{action}/" if action else "")


def test_page_shows_session_without_clinical_data(clinic):
    appointment = make_appointment(clinic, actor=clinic["therapist"])
    data = APIClient().get(_url(_issue(clinic, appointment))).data

    session = data["appointment"]
    assert session["therapist_name"] == "Ana Terapeuta"
    assert session["patient_first_name"] == "Paciente"
    assert session["can_respond"] is True
    assert session["actions"] == ["confirm", "cancel-request", "reschedule-request"]
    assert "Fictício" not in str(data)


def test_patient_can_change_answer_and_team_sees_it(clinic, django_capture_on_commit_callbacks):
    appointment = make_appointment(clinic, actor=clinic["therapist"])
    raw = _issue(clinic, appointment)
    client = APIClient()

    with django_capture_on_commit_callbacks(execute=True):
        assert client.post(_url(raw, "confirm"), {}, format="json").status_code == 200
    appointment.refresh_from_db()
    assert appointment.status == Appointment.Status.CONFIRMED
    assert appointment.patient_response == Appointment.PatientResponse.CONFIRMED

    # Mesmo link, resposta nova: deixa de estar confirmada e guarda o recado.
    with django_capture_on_commit_callbacks(execute=True):
        response = client.post(
            _url(raw, "reschedule-request"), {"note": "Posso na quinta à tarde?"}, format="json"
        )
    assert response.status_code == 200
    appointment.refresh_from_db()
    assert appointment.status == Appointment.Status.SCHEDULED
    assert appointment.patient_response == Appointment.PatientResponse.RESCHEDULE_REQUESTED
    assert appointment.patient_response_note == "Posso na quinta à tarde?"

    for person in (clinic["therapist"], clinic["receptionist"]):
        notification = notifications_of(person, "appointment.reschedule_requested").get()
        assert "Paciente" not in notification.message
        assert "quinta" not in notification.message


def test_single_action_links_still_work_once(clinic):
    appointment = make_appointment(clinic, actor=clinic["therapist"])
    raw = _issue(clinic, appointment, PublicCommunicationActionToken.Purpose.CANCEL_REQUEST)
    client = APIClient()

    assert client.post(_url(raw, "confirm"), {}, format="json").status_code == 400
    assert client.post(_url(raw, "cancel-request"), {}, format="json").status_code == 200
    assert client.post(_url(raw, "cancel-request"), {}, format="json").status_code == 400
    appointment.refresh_from_db()
    assert appointment.patient_response == Appointment.PatientResponse.CANCEL_REQUESTED
    assert appointment.status == Appointment.Status.SCHEDULED


def test_no_answers_after_session_started_or_cancelled(clinic):
    past = make_appointment(clinic, actor=clinic["therapist"], start=timezone.now() - timedelta(minutes=5))
    assert APIClient().post(_url(_issue(clinic, past), "confirm"), {}, format="json").status_code == 400

    cancelled = make_appointment(clinic, actor=clinic["therapist"], start=timezone.now() + timedelta(days=3))
    cancelled.status = Appointment.Status.CANCELLED
    cancelled.save(update_fields=["status"])
    raw = _issue(clinic, cancelled)
    assert APIClient().get(_url(raw)).data["appointment"]["can_respond"] is False
    assert APIClient().post(_url(raw, "confirm"), {}, format="json").status_code == 400


def test_rescheduling_clears_old_answer(clinic):
    from apps.scheduling.services.appointments import update_appointment

    appointment = make_appointment(clinic, actor=clinic["therapist"])
    APIClient().post(_url(_issue(clinic, appointment), "reschedule-request"), {}, format="json")
    new_start = appointment.start_time + timedelta(days=1)
    update_appointment(
        actor=clinic["receptionist"],
        appointment=appointment,
        validated_data={"start_time": new_start, "end_time": new_start + timedelta(minutes=50)},
    )
    appointment.refresh_from_db()
    assert appointment.patient_response == ""
    assert appointment.patient_response_note == ""
