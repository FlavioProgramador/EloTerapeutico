"""Página pública da clínica (dados fictícios): endereço, regras, código, CPF, marca e papéis."""

from __future__ import annotations

import io
from datetime import datetime, time, timedelta

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.communications.models import Communication, CommunicationChannelConfig, WhatsAppSettings
from apps.communications.services import whatsapp
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.models import Organization, OrganizationMembership
from apps.organizations.services.organizations import _unique_slug
from apps.scheduling.models import BookingVerification, ClinicBookingPage, OnlineBookingProfile, OnlineBookingRequest
from apps.scheduling.services import booking_page as service
from apps.scheduling.services.online_booking import available_slots, save_profile

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
URL = "/api/v1/scheduling/booking-page/"
PUBLIC = "/api/v1/public/booking/"
PHONE = "(21) 98888-7777"
CPF = "39053344705"  # CPF fictício válido


@pytest.fixture(autouse=True)
def clean(tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def team():
    owner = make_user("dona.pagina@example.test", "Dona Fictícia")
    org = make_organization(owner, "clinica-pagina")
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    people = {"owner": owner}
    for role in (Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER):
        user = make_user(f"{role}.pagina@example.test", f"Pessoa {role}")
        add_member(org, user, role, default=True)
        people[str(role)] = user
    data = {
        "is_enabled": True, "confirmation_mode": "manual", "session_minutes": 50, "buffer_minutes": 10,
        "min_notice_hours": 0, "max_days_ahead": 30, "offer_in_person": True, "offer_online": True, "intro": "",
    }
    windows = [{"weekday": day, "start_time": time(8), "end_time": time(18)} for day in range(7)]
    profile = save_profile(organization=org, therapist=people["therapist"], data=data, windows=windows)
    return {"org": org, "profile": profile, **people}


def api(team, who="owner"):
    return client_for(team[who], team["org"])


def patch(team, who="owner", **data):
    return api(team, who).patch(URL, data, format="json")


def context(slug="clinica-pagina"):
    return APIClient().get(f"{PUBLIC}{slug}/")


def tomorrow(hour=9):
    return timezone.make_aware(datetime.combine(timezone.localdate() + timedelta(days=1), time(hour)))


def book(team, slug="clinica-pagina", hour=9, **extra):
    return APIClient().post(
        f"{PUBLIC}{slug}/{team['profile'].public_id}/request/",
        {
            "start": tomorrow(hour).isoformat(), "modality": "online", "full_name": "Carla Fictícia",
            "email": "carla@example.test", "phone": PHONE, "consent": True, **extra,
        },
        format="json",
    )


# --- Compatibilidade e endereço -------------------------------------------------------


def test_without_settings_everything_works_as_before(team):
    data = context().json()
    assert [item["name"] for item in data["therapists"]] == ["Pessoa therapist"]
    assert not data["require_cpf"] and data["verification_available"] and data["policy"] == ""
    assert book(team).status_code == 201
    assert not ClinicBookingPage.objects.exists()


def test_custom_address_and_the_old_link_both_work(team):
    data = patch(team, slug="Meu-Espaco").json()
    assert data["public_path"] == "/agendar/meu-espaco"
    assert context("meu-espaco").status_code == 200 and context().status_code == 200
    assert book(team, "meu-espaco").status_code == 201
    assert book(team, hour=10).status_code == 201
    assert patch(team, slug="").json()["public_path"] == "/agendar/clinica-pagina"
    assert context("meu-espaco").status_code == 404 and context().status_code == 200


@pytest.mark.parametrize("slug", ["ab", "com espaco", "acentuação", "-a-b", "a--b", "../x", "x" * 61, "outra-pagina", "endereco-da-outra"])
def test_invalid_or_taken_address_is_refused(team, slug):
    stranger = make_user("fora.pagina@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-pagina")
    ClinicBookingPage.objects.create(organization=other, slug="endereco-da-outra")
    assert patch(team, slug=slug).status_code == 400


def test_new_clinic_never_takes_an_address_in_use(team):
    patch(team, slug="espaco-vida")
    assert _unique_slug("Espaço Vida") != "espaco-vida"
    # Mesmo se acontecer, o endereço da organização vale antes do apelido.
    other = Organization.objects.create(
        name="Outra", slug="espaco-vida", organization_type="clinic", created_by=team["owner"]
    )
    assert service.organization_by_slug("espaco-vida") == other


def test_disabled_page_shows_and_accepts_nothing(team):
    patch(team, is_enabled=False)
    assert context().json()["therapists"] == []
    assert book(team).status_code == 400


# --- Regras ---------------------------------------------------------------------------


@pytest.mark.parametrize(("clinic", "professional", "status"), [
    ("professional", "automatic", "confirmed"), ("professional", "manual", "pending"),
    ("manual", "automatic", "pending"), ("automatic", "manual", "confirmed"),
])
def test_clinic_rule_decides_the_confirmation(team, clinic, professional, status):
    OnlineBookingProfile.objects.update(confirmation_mode=professional)
    patch(team, confirmation=clinic)
    assert context().json()["therapists"][0]["requires_approval"] is (status == "pending")
    assert book(team).json()["status"] == status


def test_clinic_limits_only_tighten(team):
    OnlineBookingProfile.objects.update(min_notice_hours=24, max_days_ahead=10)
    profile = OnlineBookingProfile.objects.get()
    now = timezone.now()
    today = timezone.localdate()
    base = available_slots(profile, start_date=today, days=14, now=now)
    patch(team, min_notice_hours=1, max_days_ahead=180)
    assert available_slots(profile, start_date=today, days=14, now=now) == base
    patch(team, min_notice_hours=72, max_days_ahead=5)
    limited = available_slots(profile, start_date=today, days=14, now=now)
    assert limited and min(slot.start for slot in limited) >= now + timedelta(hours=72)
    assert max(slot.start for slot in limited).date() <= today + timedelta(days=6)
    patch(team, min_notice_hours=None, max_days_ahead=None)
    assert available_slots(profile, start_date=today, days=14, now=now) == base


def test_hidden_professional_disappears_and_cannot_be_booked(team):
    response = api(team).post(f"{URL}professionals/", {"therapist": team["therapist"].pk, "listed": False}, format="json")
    row = next(item for item in response.json()["professionals"] if item["id"] == team["therapist"].pk)
    assert row["is_open"] and not row["is_listed"]
    assert context().json()["therapists"] == [] and book(team).status_code == 400
    # Esconder não fecha a agenda: o profissional continua com a configuração dele.
    assert OnlineBookingProfile.objects.get().is_enabled
    # Salvar a própria agenda não desfaz a decisão da gestão.
    api(team, "therapist").put(
        "/api/v1/scheduling/online-booking/profile/",
        {"is_enabled": True, "is_listed": True, "windows": [{"weekday": 0, "start_time": "08:00", "end_time": "18:00"}]},
        format="json",
    )
    assert not OnlineBookingProfile.objects.get().is_listed


def test_professional_without_schedule_is_not_opened_by_management(team):
    response = api(team).post(f"{URL}professionals/", {"therapist": team["owner"].pk, "listed": True}, format="json")
    assert response.status_code == 400 and OnlineBookingProfile.objects.count() == 1


@pytest.mark.parametrize("data", [
    {"min_notice_hours": -1}, {"min_notice_hours": 721}, {"max_days_ahead": 0}, {"max_days_ahead": 181},
    {"primary_color": "red"}, {"primary_color": "#12345"}, {"secondary_color": "#1234567"},
    {"welcome": "x" * 301}, {"description": "x" * 1501}, {"policy": "x" * 3001}, {"confirmation": "sempre"},
])
def test_invalid_settings_are_refused(team, data):
    assert patch(team, **data).status_code == 400
    assert not ClinicBookingPage.objects.exists()


# --- CPF e política -------------------------------------------------------------------


def test_cpf_is_required_validated_and_encrypted(team):
    patch(team, require_cpf=True)
    assert book(team).status_code == 400
    assert book(team, cpf="111.111.111-11").status_code == 400
    assert book(team, cpf="abc").status_code == 400
    assert book(team, cpf="390.533.447-05").status_code == 201
    booking = OnlineBookingRequest.objects.get()
    assert booking.cpf == CPF
    from django.db import connection

    with connection.cursor() as cursor:
        cursor.execute(f"SELECT cpf FROM {OnlineBookingRequest._meta.db_table}")  # nosec B608
        assert CPF not in cursor.fetchone()[0]
    listing = api(team).get("/api/v1/scheduling/online-booking/requests/").content
    assert CPF.encode() not in listing


def test_cpf_is_not_kept_when_the_clinic_does_not_ask(team):
    book(team, cpf="390.533.447-05")
    assert OnlineBookingRequest.objects.get().cpf == ""


def test_confirmed_new_patient_gets_the_cpf_and_known_one_is_matched(team):
    patch(team, require_cpf=True, confirmation="automatic")
    book(team, cpf="390.533.447-05")
    patient = OnlineBookingRequest.objects.get().patient
    assert patient.cpf == CPF
    response = book(team, hour=11, cpf="390.533.447-05", email="outro@example.test", phone="(21) 97777-6666")
    assert response.status_code == 201 and set(response.json()) == {"status", "start", "therapist"}
    assert OnlineBookingRequest.objects.latest("pk").patient == patient


def test_policy_must_be_accepted(team):
    patch(team, policy="Cancele com 24 horas de antecedência.")
    assert context().json()["policy"].startswith("Cancele")
    assert book(team).status_code == 400
    assert book(team, policy_accepted=True).status_code == 201
    assert OnlineBookingRequest.objects.get().policy_accepted_at


# --- Código por WhatsApp --------------------------------------------------------------


@pytest.fixture
def otp(team, monkeypatch):
    CommunicationChannelConfig.objects.update_or_create(
        organization=team["org"], channel=Communication.Channel.WHATSAPP,
        defaults={
            "owner": team["owner"], "provider": "meta_cloud", "is_active": True,
            "connection_status": CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
        },
    )
    WhatsAppSettings.objects.create(organization=team["org"], meta_templates={"otp": "codigo_v1"})
    codes: list[str] = []
    monkeypatch.setattr(
        "apps.communications.integrations.providers.whatsapp.WhatsAppCloudProvider.send_code",
        lambda self, destination, *, template, code: codes.append(code),
    )
    assert patch(team, require_verification=True).status_code == 200
    return codes


def ask(slug="clinica-pagina", phone=PHONE):
    cache.clear()
    return APIClient().post(f"{PUBLIC}{slug}/code/", {"phone": phone}, format="json")


def test_verification_needs_a_connected_channel(team):
    assert patch(team, require_verification=True).status_code == 400
    assert ask().status_code == 400 and not BookingVerification.objects.exists()


def test_code_is_required_single_use_and_never_stored(team, otp):
    assert book(team).status_code == 400
    assert ask().status_code == 200
    row = BookingVerification.objects.get()
    assert otp[0] not in (row.code_hash, row.phone_hash) and "8888" not in row.phone_hash
    assert book(team, code=otp[0]).status_code == 201
    assert OnlineBookingRequest.objects.get().phone_verified
    assert book(team, hour=10, code=otp[0]).status_code == 400
    assert OnlineBookingRequest.objects.count() == 1


def test_code_belongs_to_the_phone_and_to_the_clinic(team, otp):
    ask()
    assert book(team, code=otp[0], phone="(21) 97777-6666").status_code == 400
    stranger = make_user("fora2.pagina@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-codigo")
    with pytest.raises(Exception, match="Código inválido"):
        service.check_code(other, PHONE, otp[0])
    assert book(team, code=otp[0]).status_code == 201


def test_wrong_codes_exhaust_even_if_the_right_one_comes_later(team, otp):
    ask()
    wrong = "000000" if otp[0] != "000000" else "111111"
    for _ in range(service.MAX_ATTEMPTS):
        cache.clear()
        assert book(team, code=wrong).status_code == 400
    cache.clear()
    assert BookingVerification.objects.get().attempts == service.MAX_ATTEMPTS
    assert book(team, code=otp[0]).status_code == 400
    assert not OnlineBookingRequest.objects.exists()


def test_code_expires(team, otp):
    ask()
    BookingVerification.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
    assert book(team, code=otp[0]).status_code == 400


def test_code_survives_a_taken_slot(team, otp):
    ask()
    service_request = OnlineBookingRequest.objects.create(
        organization=team["org"], profile=team["profile"], therapist=team["therapist"], start_time=tomorrow(9),
        end_time=tomorrow(10), modality="online", full_name="Outra", email="o@example.test", phone="1",
    )
    assert book(team, code=otp[0]).status_code == 400
    service_request.delete()
    assert book(team, code=otp[0]).status_code == 201


def test_new_code_replaces_the_old_and_resend_waits(team, otp):
    ask()
    assert ask().status_code == 400
    BookingVerification.objects.update(created_at=timezone.now() - timedelta(seconds=61))
    assert ask().status_code == 200
    if otp[0] != otp[1]:
        assert book(team, code=otp[0]).status_code == 400
    assert book(team, code=otp[1]).status_code == 201


def test_limits_per_phone_and_per_clinic(team, otp, monkeypatch):
    for _ in range(service.MAX_CODES_PER_PHONE_HOUR):
        assert ask().status_code == 200
        BookingVerification.objects.update(created_at=timezone.now() - timedelta(minutes=2))
    assert ask().status_code == 400
    monkeypatch.setattr(service, "MAX_CODES_PER_CLINIC_DAY", service.MAX_CODES_PER_PHONE_HOUR)
    assert ask(phone="(21) 97777-6666").status_code == 400
    assert len(otp) == service.MAX_CODES_PER_PHONE_HOUR


def test_code_answer_is_the_same_for_patients_and_strangers(team, otp):
    make_patient(team["org"], team["therapist"])
    known, unknown = ask(phone="(21) 99999-9999"), ask(phone="(21) 96666-5555")
    assert known.status_code == unknown.status_code == 200 and known.json() == unknown.json()


def test_lost_channel_blocks_instead_of_accepting_unverified(team, otp):
    CommunicationChannelConfig.objects.filter(channel="whatsapp").update(is_active=False)
    assert context().json()["verification_available"] is False
    assert ask().status_code == 400 and book(team).status_code == 400


def test_provider_failure_is_generic(team, otp, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("token-secreto")

    monkeypatch.setattr(whatsapp, "normalize_phone", broken)
    response = ask()
    assert response.status_code == 400 and b"secreto" not in response.content


@pytest.mark.parametrize("phone", ["", "123", "abc", "9" * 30])
def test_invalid_phone_gets_no_code(team, otp, phone):
    assert ask(phone=phone).status_code == 400 and not otp


# --- Marca ----------------------------------------------------------------------------


def picture(color="red"):
    buffer = io.BytesIO()
    Image.new("RGB", (120, 60), color).save(buffer, format="PNG")
    return SimpleUploadedFile("x.png", buffer.getvalue(), content_type="image/png")


def test_images_are_public_only_by_the_page(team):
    assert APIClient().get(f"{PUBLIC}clinica-pagina/images/logo/").status_code == 404
    api(team).post(f"{URL}images/logo/", {"file": picture()}, format="multipart")
    api(team).post(f"{URL}images/banner/", {"file": picture("blue")}, format="multipart")
    data = context().json()
    assert data["has_logo"] and data["has_banner"]
    response = APIClient().get(f"{PUBLIC}clinica-pagina/images/banner/")
    assert response["Content-Type"] == "image/png" and response["X-Content-Type-Options"] == "nosniff"
    response.getvalue()  # ler até o fim libera o arquivo
    for path in ("clinica-pagina/images/outra/", "nao-existe/images/logo/"):
        assert APIClient().get(f"{PUBLIC}{path}").status_code == 404
    assert api(team).delete(f"{URL}images/banner/").json()["has_banner"] is False
    patch(team, is_enabled=False)
    assert APIClient().get(f"{PUBLIC}clinica-pagina/images/logo/").status_code == 404


def test_public_context_has_no_internal_data(team):
    body = context().content.decode()
    for secret in (team["therapist"].email, str(team["org"].pk), '"id":' + str(team["therapist"].pk)):
        assert secret not in body


# --- Papéis ---------------------------------------------------------------------------


@pytest.mark.parametrize(("who", "reads"), [("therapist", 200), ("receptionist", 200), ("viewer", 200), ("finance", 403)])
def test_only_management_changes_the_page(team, who, reads):
    client = api(team, who)
    assert client.get(URL).status_code == reads
    assert patch(team, who, welcome="x").status_code == 403
    listed = {"therapist": team["therapist"].pk, "listed": False}
    assert client.post(f"{URL}professionals/", listed, format="json").status_code == 403
    assert client.post(f"{URL}images/logo/", {"file": picture()}, format="multipart").status_code == 403
    assert client.delete(f"{URL}images/logo/").status_code == 403
    assert not ClinicBookingPage.objects.exists()


def test_other_clinic_cannot_touch_this_one(team):
    stranger = make_user("fora3.pagina@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-papel")
    OrganizationMembership.objects.filter(organization=other, user=stranger).update(role=Role.OWNER)
    patch(team, welcome="Olá da primeira")
    client = client_for(stranger, other)
    assert client.get(URL).json()["welcome"] == ""
    response = client.post(f"{URL}professionals/", {"therapist": team["therapist"].pk, "listed": False}, format="json")
    assert response.status_code == 400 and OnlineBookingProfile.objects.get().is_listed
