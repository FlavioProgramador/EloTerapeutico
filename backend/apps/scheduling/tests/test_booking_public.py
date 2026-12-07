"""Página pública: contato, perfil, valor, perguntas, próximo horário e aviso de vaga (dados fictícios)."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.communications.models import Communication, CommunicationPreference, PublicCommunicationActionToken
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.models import ClinicProfile, OrganizationMembership, ProfessionalProfile
from apps.scheduling.models import (
    Appointment,
    ClinicBookingPage,
    OnlineBookingInterest,
    OnlineBookingRequest,
    ScheduleBlock,
)
from apps.scheduling.services.booking_public import clean_faq
from apps.scheduling.tests.test_online_booking import (  # noqa: F401  (fixtures)
    PUBLIC,
    REQUESTS,
    _book,
    _fresh_rate_limits,
    _open,
    _tomorrow_at,
)

pytestmark = pytest.mark.django_db

PAGE = "/api/v1/scheduling/booking-page/"
PROFILE = "/api/v1/scheduling/online-booking/profile/"
INTERESTS = "/api/v1/scheduling/online-booking/interests/"
PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89"
    b"\x00\x00\x00\rIDATx\x9cc\xf8\x0f\x00\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
)


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.pagina@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-pagina")
    organization.phone = "21988887777"
    organization.save(update_fields=["phone"])
    address = {"street": "Rua Fictícia", "number": "10", "district": "Centro", "city": "Rio de Janeiro", "state": "RJ"}
    ClinicProfile.objects.update_or_create(organization=organization, defaults={"address": address})
    receptionist = make_user("recepcao.pagina@example.test", "Bruno Recepção")
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST)
    return {"therapist": therapist, "organization": organization, "receptionist": receptionist}


def _page(clinic, **values):
    ClinicBookingPage.objects.update_or_create(organization=clinic["organization"], defaults=values)


def _context(clinic):
    return APIClient().get(f"{PUBLIC}{clinic['organization'].slug}/").json()


def _membership(clinic):
    return OrganizationMembership.objects.get(organization=clinic["organization"], user=clinic["therapist"])


def test_contact_and_price_only_when_the_clinic_turns_them_on(clinic):
    _open(clinic)
    ProfessionalProfile.objects.create(membership=_membership(clinic), default_session_value=Decimal("180.00"))
    data = _context(clinic)
    assert data["contact"] is None
    assert data["therapists"][0]["price"] is None

    _page(clinic, show_contact=True, show_price=True)
    data = _context(clinic)
    assert data["contact"] == {"phone": "21988887777", "address": "Rua Fictícia, 10, Centro, Rio de Janeiro - RJ"}
    assert data["therapists"][0]["price"] == "180.00"


def test_professional_profile_needs_its_own_switch(clinic):
    _open(clinic)
    professional = ProfessionalProfile.objects.create(
        membership=_membership(clinic),
        professional_title="Psicóloga",
        council_type="crp",
        council_region="05",
        council_number="12345",
        specialties=["Ansiedade", " ", "Adultos"],
        bio="Atendo adultos.",
    )
    clinic["therapist"].avatar = SimpleUploadedFile("a.png", PNG, content_type="image/png")
    clinic["therapist"].save()
    therapist = _context(clinic)["therapists"][0]
    assert [therapist["title"], therapist["bio"], therapist["has_photo"], therapist["specialties"]] == ["", "", False, []]
    photo = f"{PUBLIC}{clinic['organization'].slug}/{therapist['id']}/photo/"
    assert APIClient().get(photo).status_code == 404

    professional.is_public = True
    professional.save()
    therapist = _context(clinic)["therapists"][0]
    assert therapist["title"] == "Psicóloga" and therapist["council"] == "CRP 05/12345"
    assert therapist["specialties"] == ["Ansiedade", "Adultos"] and therapist["has_photo"] is True
    assert APIClient().get(photo).status_code == 200


def test_therapist_edits_public_profile_with_the_agenda(clinic):
    client = client_for(clinic["therapist"], clinic["organization"])
    payload = {
        "is_enabled": True,
        "windows": [{"weekday": 0, "start_time": "08:00", "end_time": "12:00"}],
        "public_profile": {"is_public": True, "professional_title": "Psicóloga", "specialties": ["Casais", ""], "bio": "Oi"},
    }
    response = client.put(PROFILE, payload, format="json")
    assert response.status_code == 200, response.content
    assert response.json()["public_profile"]["specialties"] == ["Casais"]
    assert ProfessionalProfile.objects.get(membership=_membership(clinic)).is_public is True
    too_many = {**payload, "public_profile": {"specialties": [f"Tema {i}" for i in range(7)]}}
    assert client.put(PROFILE, too_many, format="json").status_code == 400


def test_faq_is_cleaned_and_limited(clinic):
    manager = client_for(clinic["therapist"], clinic["organization"])
    OrganizationMembership.objects.filter(user=clinic["therapist"]).update(role=OrganizationMembership.Role.OWNER)
    faq = [{"question": " Atendem convênio? ", "answer": "Não, só particular."}, {"question": "", "answer": ""}]
    response = manager.patch(PAGE, {"faq": faq, "show_contact": True}, format="json")
    assert response.status_code == 200, response.content
    assert response.json()["faq"] == [{"question": "Atendem convênio?", "answer": "Não, só particular."}]
    assert manager.patch(PAGE, {"faq": [{"question": "Só pergunta"}]}, format="json").status_code == 400
    assert manager.patch(PAGE, {"faq": [{"question": "P", "answer": "R"}] * 9}, format="json").status_code == 400
    receptionist = client_for(clinic["receptionist"], clinic["organization"])
    assert receptionist.patch(PAGE, {"show_contact": False}, format="json").status_code == 403
    assert clean_faq([]) == []


def test_empty_week_points_to_the_next_free_time(clinic):
    profile = _open(clinic, max_days_ahead=60)
    first_free = _tomorrow_at(8) + timedelta(days=20)
    # Tudo ocupado até o dia escolhido: a semana atual fica vazia.
    ScheduleBlock.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        start_time=_tomorrow_at(0) - timedelta(days=1),
        end_time=first_free,
        is_active=True,
    )
    url = f"{PUBLIC}{clinic['organization'].slug}/{profile.public_id}/slots/"
    data = APIClient().get(url).json()
    assert data["days"] == {}
    assert data["next"] is not None and data["next"].startswith(first_free.date().isoformat())
    full = APIClient().get(url, {"start": first_free.date().isoformat()}).json()
    assert full["days"] and full["next"] is None


def test_new_patient_gets_price_whatsapp_choice_and_a_personal_link(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic, confirmation_mode="automatic")
    ProfessionalProfile.objects.create(membership=_membership(clinic), default_session_value=Decimal("150.00"))
    with django_capture_on_commit_callbacks(execute=True):
        response = _book(clinic, profile, _tomorrow_at(10), whatsapp_reminders=True)
    assert response.status_code == 201, response.content
    booking = OnlineBookingRequest.objects.get()
    # Sem o WhatsApp da clínica conectado, o pedido de lembrete é ignorado.
    assert booking.whatsapp_reminders is False
    patient = booking.patient
    assert patient.session_value == Decimal("150.00")
    assert CommunicationPreference.objects.get(patient=patient).allow_whatsapp is False
    message = Communication.objects.get(source_event="agenda.online_booking_confirmed")
    assert "/comunicacoes/acao/" in message.body
    token = PublicCommunicationActionToken.objects.get(appointment=booking.appointment)
    assert token.purpose == PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT


def test_known_patient_preferences_do_not_change_from_the_page(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic, confirmation_mode="automatic")
    patient = make_patient(clinic["organization"], clinic["therapist"])
    with django_capture_on_commit_callbacks(execute=True):
        _book(clinic, profile, _tomorrow_at(11), email=patient.email)
    assert OnlineBookingRequest.objects.get().patient_id == patient.pk
    assert not CommunicationPreference.objects.filter(patient=patient, allow_whatsapp=False).exists()


def test_interest_is_saved_once_and_answer_never_reveals_it(clinic):
    profile = _open(clinic)
    url = f"{PUBLIC}{clinic['organization'].slug}/{profile.public_id}/interest/"
    body = {"full_name": "Carla Fictícia", "email": "Carla@example.test", "period": "morning", "consent": True}
    first = APIClient().post(url, body, format="json")
    second = APIClient().post(url, {**body, "period": "evening"}, format="json")
    assert first.status_code == second.status_code == 201 and first.json() == second.json()
    interest = OnlineBookingInterest.objects.get()
    assert interest.email == "carla@example.test" and interest.period == "evening"
    assert APIClient().post(url, {**body, "consent": False}, format="json").status_code == 400
    assert APIClient().post(url, {**body, "website": "x"}, format="json").status_code == 201
    assert OnlineBookingInterest.objects.count() == 1


def test_cancelled_session_warns_matching_interests_once(clinic, django_capture_on_commit_callbacks):
    profile = _open(clinic)
    url = f"{PUBLIC}{clinic['organization'].slug}/{profile.public_id}/interest/"
    for email, period in (("manha@example.test", "morning"), ("noite@example.test", "evening")):
        APIClient().post(url, {"full_name": "Pessoa Fictícia", "email": email, "period": period, "consent": True}, format="json")
    patient = make_patient(clinic["organization"], clinic["therapist"])
    appointment = Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=patient,
        start_time=_tomorrow_at(9),
        end_time=_tomorrow_at(9, 50),
        session_value=Decimal("150.00"),
    )
    client = client_for(clinic["therapist"], clinic["organization"])
    with django_capture_on_commit_callbacks(execute=True):
        response = client.post(
            f"/api/v1/scheduling/appointments/{appointment.pk}/cancel/",
            {"cancellation_reason": "Paciente pediu.", "scope": "occurrence"},
            format="json",
        )
    assert response.status_code in {200, 201}, response.content
    notified = OnlineBookingInterest.objects.get(email="manha@example.test")
    assert notified.status == OnlineBookingInterest.Status.NOTIFIED
    assert OnlineBookingInterest.objects.get(email="noite@example.test").status == OnlineBookingInterest.Status.WAITING
    message = Communication.objects.get(source_event="agenda.online_booking_interest")
    assert message.recipients.get().destination == "manha@example.test" and message.patient_id is None


def test_team_sees_and_removes_interests_by_scope(clinic):
    profile = _open(clinic)
    url = f"{PUBLIC}{clinic['organization'].slug}/{profile.public_id}/interest/"
    APIClient().post(url, {"full_name": "Pessoa Fictícia", "email": "p@example.test", "consent": True}, format="json")
    interest = OnlineBookingInterest.objects.get()
    team = client_for(clinic["receptionist"], clinic["organization"])
    assert [item["id"] for item in team.get(INTERESTS).json()] == [interest.pk]
    colleague = make_user("colega.pagina@example.test", "Colega Fictícia")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    assert client_for(colleague, clinic["organization"]).get(INTERESTS).json() == []
    assert client_for(colleague, clinic["organization"]).delete(f"{INTERESTS}{interest.pk}/").status_code == 404
    assert team.delete(f"{INTERESTS}{interest.pk}/").status_code == 204
    interest.refresh_from_db()
    assert interest.status == OnlineBookingInterest.Status.REMOVED
    stranger = make_user("fora.pagina@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-pagina")
    assert client_for(stranger, other).get(INTERESTS).json() == []
    assert REQUESTS  # o módulo de pedidos continua o mesmo
