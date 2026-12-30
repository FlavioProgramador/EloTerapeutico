"""Marcar sessão pelo portal: mesmas regras da página pública, sem digitar dados (tudo fictício)."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.models import InAppNotification, PatientPortalAccess
from apps.communications.services.patient_portal import overview
from apps.communications.tests.test_system_notifications import add_member, make_organization, make_patient, make_user
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment, ClinicBookingPage, OnlineBookingProfile, OnlineBookingRequest
from apps.scheduling.services.online_booking import decline_request
from apps.scheduling.tests.test_online_booking import _fresh_rate_limits, _open, _tomorrow_at  # noqa: F401  (fixture)

pytestmark = pytest.mark.django_db

PORTAL = "/api/v1/public/communications/portal/"


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.marcar@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-marcar")
    patient = make_patient(organization, therapist)
    patient.email = "paciente.marcar@example.test"
    patient.save()
    return {"therapist": therapist, "organization": organization, "patient": patient}


def portal(patient):
    session, raw = PatientPortalAccess.issue(
        patient=patient, kind=PatientPortalAccess.Kind.SESSION, ttl=timedelta(hours=1)
    )
    client = APIClient()
    client.credentials(HTTP_X_PORTAL_SESSION=raw)
    return session, client


def book(client, start, **data):
    return client.post(f"{PORTAL}book/", {"start": start.isoformat(), "modality": "online", **data}, format="json")


def free_starts(client):
    start = (timezone.localdate() + timedelta(days=1)).isoformat()
    response = client.post(f"{PORTAL}slots/", {"start": start}, format="json")
    assert response.status_code == 200, response.data
    return response.data["slots"]


def test_request_waits_for_the_clinic_without_typing_anything(clinic):
    _open(clinic)
    session, client = portal(clinic["patient"])
    offer = overview(session)["booking"]
    assert (offer["therapist"], offer["minutes"], offer["confirms_alone"]) == ("Ana Terapeuta", 50, False)
    start = _tomorrow_at(10)
    assert start in free_starts(client)

    response = book(client, start, message="Prefiro pela manhã.")

    assert (response.status_code, response.data["status"]) == (201, "pending")
    booking = OnlineBookingRequest.objects.get()
    assert (booking.patient, booking.full_name) == (clinic["patient"], clinic["patient"].full_name)
    [shown] = overview(session)["booking_requests"]
    assert (shown["start_time"], shown["status"]) == (start, "pending")
    assert start not in free_starts(client)
    assert not Appointment.objects.exists()


def test_automatic_confirmation_creates_the_session(clinic):
    _open(clinic, confirmation_mode="automatic")
    session, client = portal(clinic["patient"])

    assert book(client, _tomorrow_at(10)).data["status"] == "confirmed"

    appointment = Appointment.objects.get()
    assert (appointment.patient, appointment.appointment_type) == (clinic["patient"], "psychotherapy")
    assert overview(session)["booking_requests"] == []


def test_same_email_books_for_who_entered(clinic):
    """Família com o mesmo e-mail: vale o cadastro da sessão, não o primeiro encontrado."""

    _open(clinic)
    sibling = make_patient(clinic["organization"], clinic["therapist"], cpf="111.444.777-35")
    sibling.email = clinic["patient"].email
    sibling.save()
    _, client = portal(sibling)

    assert book(client, _tomorrow_at(10)).status_code == 201
    assert OnlineBookingRequest.objects.get().patient == sibling


def test_long_name_fits_the_request(clinic):
    _open(clinic)
    clinic["patient"].full_name = "Nome Fictício " + "Longo " * 35
    clinic["patient"].save()
    _, client = portal(clinic["patient"])
    assert book(client, _tomorrow_at(10)).status_code == 201
    assert len(OnlineBookingRequest.objects.get().full_name) <= 160


def test_no_booking_without_an_open_schedule(clinic):
    session, client = portal(clinic["patient"])
    assert overview(session)["booking"] is None

    _open(clinic)
    closings = (
        lambda: OnlineBookingProfile.objects.update(is_enabled=False),
        lambda: OnlineBookingProfile.objects.update(is_enabled=True, is_listed=False),
        lambda: (
            OnlineBookingProfile.objects.update(is_listed=True),
            ClinicBookingPage.objects.update_or_create(
                organization=clinic["organization"], defaults={"is_enabled": False}
            ),
        ),
    )
    for close in closings:
        close()
        assert overview(session)["booking"] is None
        assert book(client, _tomorrow_at(10)).status_code == 400
        assert client.post(f"{PORTAL}slots/", {"start": "2030-01-01"}, format="json").status_code == 400
    assert not OnlineBookingRequest.objects.exists()


def test_colleague_schedule_is_not_offered(clinic):
    colleague = make_user("colega.marcar@example.test", "Caio Colega")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST, default=True)
    _open({**clinic, "therapist": colleague})

    session, client = portal(clinic["patient"])

    assert overview(session)["booking"] is None
    assert book(client, _tomorrow_at(10)).status_code == 400


@pytest.mark.parametrize("data", [{"modality": "telepatia"}, {"hour": (10, 7)}, {"days": -3}])
def test_only_offered_times_and_modalities(clinic, data):
    _open(clinic)
    _, client = portal(clinic["patient"])
    start = _tomorrow_at(*data.pop("hour", (10,))) + timedelta(days=data.pop("days", 0))

    assert book(client, start, **data).status_code == 400
    assert not OnlineBookingRequest.objects.exists()


def test_own_session_with_a_colleague_blocks_the_time(clinic):
    _open(clinic)
    colleague = make_user("colega.marcar@example.test", "Caio Colega")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST, default=True)
    start = _tomorrow_at(10)
    Appointment.objects.create(
        organization=clinic["organization"],
        therapist=colleague,
        patient=clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=0,
    )
    _, client = portal(clinic["patient"])

    assert start not in free_starts(client)
    assert "neste horário" in book(client, start).data["detail"]


def test_pending_requests_are_limited(clinic):
    _open(clinic)
    _, client = portal(clinic["patient"])
    assert [book(client, _tomorrow_at(hour)).status_code for hour in (10, 11, 14)] == [201, 201, 400]


def test_declined_request_shows_the_reason_for_a_week(clinic):
    _open(clinic)
    session, client = portal(clinic["patient"])
    book(client, _tomorrow_at(10))
    decline_request(booking=OnlineBookingRequest.objects.get(), actor=clinic["therapist"], reason="Estarei em curso.")

    [shown] = overview(session)["booking_requests"]
    assert (shown["status"], shown["decline_reason"]) == ("declined", "Estarei em curso.")

    OnlineBookingRequest.objects.update(decided_at=timezone.now() - timedelta(days=8))
    assert overview(session)["booking_requests"] == []


def test_another_patient_does_not_see_the_request(clinic):
    _open(clinic)
    _, client = portal(clinic["patient"])
    book(client, _tomorrow_at(10))
    other, _ = portal(make_patient(clinic["organization"], clinic["therapist"], cpf="111.444.777-35"))
    assert overview(other)["booking_requests"] == []


def test_team_is_notified(clinic, django_capture_on_commit_callbacks):
    _open(clinic)
    _, client = portal(clinic["patient"])
    with django_capture_on_commit_callbacks(execute=True):
        book(client, _tomorrow_at(10))
    assert InAppNotification.objects.filter(recipient=clinic["therapist"]).exists()


def test_booking_needs_a_session(clinic):
    _open(clinic)
    assert book(APIClient(), _tomorrow_at(10)).status_code == 401
    assert APIClient().post(f"{PORTAL}slots/", {"start": "2030-01-01"}, format="json").status_code == 401
