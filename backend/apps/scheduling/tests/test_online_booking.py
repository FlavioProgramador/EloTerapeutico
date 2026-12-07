"""Agendamento online pelo paciente (dados fictícios)."""

from __future__ import annotations

from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.core import mail
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.models import Communication, CommunicationChannelConfig, InAppNotification
from apps.communications.services.creation import create_communication
from apps.communications.services.dispatch import process_due_communications
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, OnlineBookingProfile, OnlineBookingRequest, ScheduleBlock
from apps.scheduling.services.online_booking import available_slots

pytestmark = pytest.mark.django_db

PROFILE = "/api/v1/scheduling/online-booking/profile/"
REQUESTS = "/api/v1/scheduling/online-booking/requests/"
PUBLIC = "/api/v1/public/booking/"
ALL_WEEK = [{"weekday": day, "start_time": "08:00", "end_time": "18:00"} for day in range(7)]


@pytest.fixture(autouse=True)
def _fresh_rate_limits():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.agenda@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-agenda-online")
    receptionist = make_user("recepcao.agenda@example.test", "Bruno Recepção")
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST, default=True)
    return {"therapist": therapist, "organization": organization, "receptionist": receptionist}


def _open(clinic, **overrides):
    payload = {
        "is_enabled": True,
        "confirmation_mode": "manual",
        "session_minutes": 50,
        "buffer_minutes": 10,
        "min_notice_hours": 0,
        "max_days_ahead": 30,
        "offer_in_person": True,
        "offer_online": True,
        "intro": "Primeira conversa sem compromisso.",
        "windows": ALL_WEEK,
        **overrides,
    }
    response = client_for(clinic["therapist"], clinic["organization"]).put(PROFILE, payload, format="json")
    assert response.status_code == 200, response.content
    return OnlineBookingProfile.objects.get(therapist=clinic["therapist"])


def _tomorrow_at(hour: int, minute: int = 0) -> datetime:
    day = timezone.localdate() + timedelta(days=1)
    return timezone.make_aware(datetime.combine(day, time(hour, minute)))


def _book(clinic, profile, start: datetime, **overrides):
    payload = {
        "start": start.isoformat(),
        "modality": "online",
        "full_name": "Carla Fictícia",
        "email": "carla.ficticia@example.test",
        "phone": "(21) 98888-7777",
        "message": "Gostaria de começar terapia.",
        "consent": True,
        **overrides,
    }
    return APIClient().post(
        f"{PUBLIC}{clinic['organization'].slug}/{profile.public_id}/request/", payload, format="json"
    )


def test_profile_is_saved_with_windows_and_rejects_overlaps(clinic):
    profile = _open(clinic)
    assert profile.windows.count() == 7
    data = client_for(clinic["therapist"], clinic["organization"]).get(PROFILE).json()
    assert data["public_path"] == f"/agendar/{clinic['organization'].slug}"
    assert data["can_offer"] is True

    overlap = [
        {"weekday": 0, "start_time": "08:00", "end_time": "12:00"},
        {"weekday": 0, "start_time": "11:00", "end_time": "13:00"},
    ]
    response = client_for(clinic["therapist"], clinic["organization"]).put(
        PROFILE, {"is_enabled": True, "windows": overlap}, format="json"
    )
    assert response.status_code == 400


def test_receptionist_cannot_open_own_booking_page(clinic):
    response = client_for(clinic["receptionist"], clinic["organization"]).put(
        PROFILE, {"is_enabled": True, "windows": ALL_WEEK}, format="json"
    )
    assert response.status_code in {400, 403}
    assert not OnlineBookingProfile.objects.filter(therapist=clinic["receptionist"]).exists()


def test_slots_skip_busy_time_notice_and_horizon(clinic):
    profile = _open(clinic, min_notice_hours=0, max_days_ahead=3)
    patient = make_patient(clinic["organization"], clinic["therapist"])
    Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=patient,
        start_time=_tomorrow_at(9),
        end_time=_tomorrow_at(9, 50),
        session_value=Decimal("150.00"),
    )
    ScheduleBlock.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        start_time=_tomorrow_at(14),
        end_time=_tomorrow_at(16),
        is_active=True,
    )
    tomorrow = timezone.localdate() + timedelta(days=1)
    starts = {slot.start for slot in available_slots(profile, start_date=tomorrow, days=1)}
    assert _tomorrow_at(8) in starts  # 8:00-8:50 + 10 min de folga cabe antes da sessão das 9h
    assert _tomorrow_at(9) not in starts
    assert _tomorrow_at(10) in starts
    assert _tomorrow_at(14) not in starts and _tomorrow_at(15) not in starts
    # Além do alcance configurado não há horários.
    far = timezone.localdate() + timedelta(days=10)
    assert available_slots(profile, start_date=far, days=1) == []

    profile.min_notice_hours = 24 * 5
    profile.save(update_fields=["min_notice_hours"])
    assert available_slots(profile, start_date=tomorrow, days=1) == []


def test_public_page_lists_open_therapists_only(clinic):
    profile = _open(clinic)
    context = APIClient().get(f"{PUBLIC}{clinic['organization'].slug}/").json()
    assert [item["id"] for item in context["therapists"]] == [str(profile.public_id)]
    assert context["therapists"][0]["requires_approval"] is True

    slots = APIClient().get(
        f"{PUBLIC}{clinic['organization'].slug}/{profile.public_id}/slots/",
        {"start": (timezone.localdate() + timedelta(days=1)).isoformat()},
    ).json()
    assert slots["days"]

    # Quem sai da equipe some da página, mesmo com a agenda aberta.
    OrganizationMembership.objects.filter(user=clinic["therapist"]).update(
        status=OrganizationMembership.Status.SUSPENDED
    )
    assert APIClient().get(f"{PUBLIC}{clinic['organization'].slug}/").json()["therapists"] == []


def test_manual_request_holds_slot_and_warns_team_until_confirmed(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic)
    start = _tomorrow_at(10)
    with django_capture_on_commit_callbacks(execute=True):
        response = _book(clinic, profile, start)
    assert response.status_code == 201, response.content
    assert response.json()["status"] == "pending"
    booking = OnlineBookingRequest.objects.get()
    assert booking.patient is None and not Appointment.objects.exists()
    # O horário fica segurado para outra pessoa.
    assert _book(clinic, profile, start, email="outra@example.test").status_code == 400
    notices = InAppNotification.objects.filter(notification_type="agenda.online_booking_requested")
    assert {n.recipient_id for n in notices} == {clinic["therapist"].pk, clinic["receptionist"].pk}
    assert all("Carla" not in n.message for n in notices)

    team = client_for(clinic["receptionist"], clinic["organization"])
    assert [item["id"] for item in team.get(REQUESTS, {"status": "pending"}).json()] == [booking.pk]
    with django_capture_on_commit_callbacks(execute=True):
        confirmed = team.post(f"{REQUESTS}{booking.pk}/confirm/")
    assert confirmed.status_code == 200, confirmed.content

    booking.refresh_from_db()
    appointment = booking.appointment
    assert booking.status == OnlineBookingRequest.Status.CONFIRMED
    assert appointment.origin == Appointment.Origin.ONLINE_BOOKING
    assert appointment.appointment_type == Appointment.AppointmentType.ASSESSMENT
    assert appointment.start_time == start and appointment.modality == "online"
    patient = Patient.objects.get(pk=appointment.patient_id)
    assert patient.full_name == "Carla Fictícia" and patient.referral_source == "Agendamento online"
    assert team.post(f"{REQUESTS}{booking.pk}/confirm/").status_code == 400


def test_automatic_mode_creates_session_for_known_patient_without_revealing_it(
    clinic, django_capture_on_commit_callbacks
):
    profile = _open(clinic, confirmation_mode="automatic")
    patient = make_patient(clinic["organization"], clinic["therapist"])
    with django_capture_on_commit_callbacks(execute=True):
        response = _book(clinic, profile, _tomorrow_at(11), email=patient.email.upper())
    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "confirmed"
    assert set(body) == {"status", "start", "therapist"}  # nada sobre o cadastro
    booking = OnlineBookingRequest.objects.get()
    assert booking.patient_id == patient.pk
    assert booking.appointment.patient_id == patient.pk
    assert booking.appointment.appointment_type == Appointment.AppointmentType.PSYCHOTHERAPY
    assert Patient.objects.filter(organization=clinic["organization"]).count() == 1
    assert InAppNotification.objects.filter(notification_type="agenda.online_booking_confirmed").exists()


def test_decline_frees_the_slot(clinic):
    profile = _open(clinic)
    start = _tomorrow_at(13)
    _book(clinic, profile, start)
    booking = OnlineBookingRequest.objects.get()
    response = client_for(clinic["therapist"], clinic["organization"]).post(
        f"{REQUESTS}{booking.pk}/decline/", {"reason": "Horário reservado para retorno."}, format="json"
    )
    assert response.status_code == 200
    booking.refresh_from_db()
    assert booking.status == OnlineBookingRequest.Status.DECLINED
    assert booking.decline_reason == "Horário reservado para retorno."
    assert _book(clinic, profile, start, email="outra@example.test").status_code == 201


def test_requests_are_isolated_by_organization_and_therapist(clinic):
    profile = _open(clinic)
    _book(clinic, profile, _tomorrow_at(10))
    booking = OnlineBookingRequest.objects.get()

    colleague = make_user("colega.agenda@example.test", "Colega Fictícia")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    assert client_for(colleague, clinic["organization"]).get(REQUESTS).json() == []
    assert client_for(colleague, clinic["organization"]).post(f"{REQUESTS}{booking.pk}/confirm/").status_code == 404

    stranger = make_user("outra.clinica@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-clinica-agenda")
    assert client_for(stranger, other).get(REQUESTS).json() == []
    assert client_for(stranger, other).post(f"{REQUESTS}{booking.pk}/decline/").status_code == 404


def test_public_request_validations(clinic):
    profile = _open(clinic, offer_in_person=False)
    start = _tomorrow_at(10)
    assert _book(clinic, profile, start, modality="in_person").status_code == 400
    assert _book(clinic, profile, start, consent=False).status_code == 400
    assert _book(clinic, profile, _tomorrow_at(10, 7)).status_code == 400  # fora da grade
    # Robô que preenche o campo escondido: resposta igual, nada criado.
    trap = _book(clinic, profile, start, website="http://spam.example.test")
    assert trap.status_code == 201
    assert not OnlineBookingRequest.objects.exists()


# Aviso de recusa ------------------------------------------------------------------


def _decline(clinic, booking, capture, reason=""):
    with capture(execute=True):
        response = client_for(clinic["therapist"], clinic["organization"]).post(
            f"{REQUESTS}{booking.pk}/decline/", {"reason": reason}, format="json"
        )
    assert response.status_code == 200, response.content


def test_decline_emails_new_person_without_creating_a_patient(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic)
    _book(clinic, profile, _tomorrow_at(13))
    booking = OnlineBookingRequest.objects.get()
    _decline(clinic, booking, django_capture_on_commit_callbacks, "Agenda fechada neste dia.")

    message = Communication.objects.get(source_event="agenda.online_booking_declined")
    assert message.organization_id == clinic["organization"].pk and message.patient_id is None
    assert "Olá, Carla." in message.body and "Agenda fechada neste dia." in message.body
    recipient = message.recipients.get()
    assert recipient.destination == "carla.ficticia@example.test"
    assert recipient.recipient_type == recipient.RecipientType.CUSTOM
    assert recipient.destination_masked != recipient.destination
    assert not Patient.objects.exists()

    process_due_communications()
    assert [sent.to for sent in mail.outbox] == [["carla.ficticia@example.test"]]


def test_decline_of_known_patient_still_goes_to_the_registered_email(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic)
    patient = make_patient(clinic["organization"], clinic["therapist"])
    # Bate pelo telefone, mas digitou outro e-mail: quem recebe é o e-mail da ficha.
    Patient.objects.filter(pk=patient.pk).update(phone="21988887777")
    _book(clinic, profile, _tomorrow_at(13), email="outro.endereco@example.test")
    booking = OnlineBookingRequest.objects.get()
    assert booking.patient_id == patient.pk
    _decline(clinic, booking, django_capture_on_commit_callbacks)
    message = Communication.objects.get(source_event="agenda.online_booking_declined")
    assert message.recipients.get().destination == patient.email


def test_decline_of_known_patient_without_email_does_not_use_the_typed_one(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic)
    patient = make_patient(clinic["organization"], clinic["therapist"])
    Patient.objects.filter(pk=patient.pk).update(phone="21988887777", email="")
    _book(clinic, profile, _tomorrow_at(13), email="outro.endereco@example.test")
    _decline(clinic, OnlineBookingRequest.objects.get(), django_capture_on_commit_callbacks)
    assert not Communication.objects.filter(source_event="agenda.online_booking_declined").exists()


@pytest.mark.parametrize("name", ["golpe.example.test/premio agora", "R$500 gratis", "<b>Oi</b> Fulana"])
def test_decline_does_not_relay_text_hidden_in_the_name(clinic, django_capture_on_commit_callbacks, name):
    profile = _open(clinic)
    _book(clinic, profile, _tomorrow_at(13), full_name=name)
    _decline(clinic, OnlineBookingRequest.objects.get(), django_capture_on_commit_callbacks)
    message = Communication.objects.get(source_event="agenda.online_booking_declined")
    assert message.body.startswith("Olá.\n")
    assert name.split(" ")[0] not in message.body


def test_failed_email_does_not_undo_the_decline(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic)
    _book(clinic, profile, _tomorrow_at(13))
    booking = OnlineBookingRequest.objects.get()
    CommunicationChannelConfig.objects.update_or_create(
        organization=clinic["organization"], channel="email", defaults={"owner": clinic["therapist"], "is_active": False}
    )
    _decline(clinic, booking, django_capture_on_commit_callbacks)
    booking.refresh_from_db()
    assert booking.status == OnlineBookingRequest.Status.DECLINED
    assert not Communication.objects.filter(source_event="agenda.online_booking_declined").exists()


@pytest.mark.parametrize("case", ["pending", "other_clinic", "with_patient"])
def test_booking_destination_is_only_for_a_declined_request_of_the_same_clinic(clinic, case):
    profile = _open(clinic)
    _book(clinic, profile, _tomorrow_at(13))
    booking = OnlineBookingRequest.objects.get()
    if case != "pending":
        booking.status = OnlineBookingRequest.Status.DECLINED
    if case == "other_clinic":
        booking.organization = make_organization(make_user("fora.recusa@example.test", "Pessoa"), "outra-recusa")
    if case == "with_patient":
        booking.patient = make_patient(clinic["organization"], clinic["therapist"])
    booking.save()
    with pytest.raises(ValidationError):
        create_communication(
            owner=clinic["therapist"], created_by=None, organization=clinic["organization"], channel="email",
            category="patient_message", subject="x", body="x", idempotency_key="k", booking_request=booking,
        )
