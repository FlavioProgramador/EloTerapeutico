"""O plano da clínica vale em todos os módulos, por requisições reais com JWT."""

from __future__ import annotations

from datetime import time, timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import URLPattern, URLResolver, get_resolver
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing.api.access.plan_gate import GATED_MODULES, UNGATED_PREFIXES, required_feature
from apps.billing.models import Plan, Subscription
from apps.billing.services.features import MEGABYTE
from apps.communications.models import InAppNotification
from apps.communications.tests.test_system_notifications import add_member, make_organization, make_patient, make_user
from apps.finances.models import FinancialTransaction, MonthlySubscription
from apps.finances.services.recurring_billing import bill_due_subscriptions
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient
from apps.records.services.clinical_document_scanning import create_quarantined_document
from apps.records.treatment_models import ClinicalDocument
from apps.scheduling.models import Appointment, OnlineBookingProfile, OnlineBookingRequest
from apps.scheduling.services.online_booking import available_slots, save_profile
from apps.users.services.sessions import issue_token_pair

pytestmark = pytest.mark.django_db

Role = OrganizationMembership.Role

# Uma leitura e uma escrita de cada módulo vendido por plano.
MODULES = {
    "financial": ("finances/", "finances/"),
    "forms": ("forms/", "forms/"),
    "documents": ("documents/templates/", "documents/templates/"),
    "agenda": ("scheduling/appointments/", "scheduling/appointments/"),
    "clinical_records": ("records/clinical-templates/", "records/clinical-templates/"),
}
INCLUDED = {
    "essencial": {"documents", "agenda", "clinical_records"},
    "profissional": {*MODULES, "reports"},
    "premium": {*MODULES, "reports"},
}


@pytest.fixture(autouse=True)
def _billing(settings):
    settings.BILLING_REQUIRE_SUBSCRIPTION = True
    settings.BILLING_ENFORCE_PATIENT_LIMITS = True


def subscribe(user, slug, **plan_changes):
    plan = Plan.objects.get(slug=slug)
    if plan_changes:
        Plan.objects.filter(pk=plan.pk).update(**plan_changes)
    Subscription.objects.filter(user=user).delete()
    return Subscription.objects.create(
        user=user,
        plan=plan,
        status=Subscription.Status.ACTIVE,
        current_period_end=timezone.now() + timedelta(days=30),
    )


def signed_in(user, organization) -> APIClient:
    """Cliente com token de verdade: ``force_authenticate`` pularia a regra."""

    client = APIClient()
    tokens = issue_token_pair(user=user, request=None)
    access = tokens["access"] if isinstance(tokens, dict) else tokens.access
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}", HTTP_X_ORGANIZATION_ID=str(organization.pk))
    return client


@pytest.fixture
def clinic():
    owner = make_user("dona.plano@example.test", "Dona Fictícia")
    organization = make_organization(owner, "clinica-plano")
    OrganizationMembership.objects.filter(user=owner).update(role=Role.OWNER)
    return owner, organization, make_patient(organization, owner)


def assert_restricted(response, code, feature):
    assert response.status_code == 403, response.data
    assert response.data["error"]["code"] == code
    assert response.data["error"]["details"]["feature"] == feature


def new_income(patient):
    return {
        "transaction_type": "income",
        "category": "session",
        "amount": "10.00",
        "patient": patient.pk,
        "description": "Sessão fictícia",
    }


# --- Recursos por plano -----------------------------------------------------------


@pytest.mark.parametrize("slug", INCLUDED)
@pytest.mark.parametrize("feature", MODULES)
def test_each_plan_and_module(clinic, slug, feature):
    owner, organization, _ = clinic
    subscribe(owner, slug)
    client = signed_in(owner, organization)
    read, write = MODULES[feature]

    assert client.get(f"/api/v1/{read}").status_code == 200
    response = client.post(f"/api/v1/{write}", {}, format="json")
    if feature in INCLUDED[slug]:
        # Passou pela regra do plano; o corpo vazio é que não é válido.
        assert response.status_code == 400, response.data
    else:
        assert_restricted(response, "PLAN_FEATURE_REQUIRED", feature)


@pytest.mark.parametrize("slug", INCLUDED)
def test_reports_by_plan(clinic, slug):
    owner, organization, _ = clinic
    subscribe(owner, slug)
    client = signed_in(owner, organization)

    # O resumo da página inicial é de todos os planos.
    assert client.get("/api/v1/reports/overview/").status_code == 200
    for path in ("reports/appointments/", "reports/export/?type=appointments&format=csv"):
        response = client.get(f"/api/v1/{path}")
        if "reports" in INCLUDED[slug]:
            assert response.status_code == 200
        else:
            assert_restricted(response, "PLAN_FEATURE_REQUIRED", "reports")


def test_downgrade_keeps_data_readable_and_untouched(clinic):
    owner, organization, patient = clinic
    subscribe(owner, "profissional")
    client = signed_in(owner, organization)
    created = client.post("/api/v1/finances/", new_income(patient), format="json")
    assert created.status_code == 201, created.data
    detail = f"/api/v1/finances/{created.data['id']}/"

    subscribe(owner, "essencial")

    assert client.get(detail).data["id"] == created.data["id"]
    assert client.get("/api/v1/finances/export/").status_code == 200
    for response in (
        client.post("/api/v1/finances/", new_income(patient), format="json"),
        client.patch(detail, {"amount": "99.00"}, format="json"),
        client.patch(f"{detail}pay/", {}, format="json"),
        client.delete(detail),
    ):
        assert_restricted(response, "PLAN_FEATURE_REQUIRED", "financial")
    charge = FinancialTransaction.objects.get(pk=created.data["id"])
    assert str(charge.amount) == "10.00"
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PENDING

    subscribe(owner, "profissional")
    assert client.patch(detail, {"amount": "99.00"}, format="json").status_code == 200


def test_team_uses_the_owner_plan_not_their_own(clinic):
    owner, organization, _ = clinic
    subscribe(owner, "essencial")
    colleague = make_user("colega.plano@example.test", "Colega Fictício")
    add_member(organization, colleague, Role.THERAPIST, default=True)
    client = signed_in(colleague, organization)
    assert_restricted(client.post("/api/v1/forms/", {}, format="json"), "PLAN_FEATURE_REQUIRED", "forms")

    # Um plano maior da própria pessoa não abre o recurso na clínica dos outros...
    subscribe(colleague, "premium")
    assert_restricted(client.post("/api/v1/forms/", {}, format="json"), "PLAN_FEATURE_REQUIRED", "forms")

    # ...e um menor não tira o que a clínica paga.
    subscribe(colleague, "essencial")
    subscribe(owner, "premium")
    assert client.post("/api/v1/forms/", {}, format="json").status_code == 400


def test_member_with_own_plan_in_a_clinic_whose_plan_ended(clinic):
    owner, organization, patient = clinic
    subscription = subscribe(owner, "premium")
    subscription.status = Subscription.Status.EXPIRED
    subscription.save()
    colleague = make_user("colega.vencida@example.test", "Colega Fictício")
    add_member(organization, colleague, Role.ADMIN, default=True)
    subscribe(colleague, "premium")
    client = signed_in(colleague, organization)

    assert client.get("/api/v1/scheduling/appointments/").status_code == 200
    response = client.post("/api/v1/scheduling/appointments/", {}, format="json")
    assert_restricted(response, "CLINIC_SUBSCRIPTION_INACTIVE", "agenda")

    detail = f"/api/v1/patients/{patient.pk}/"
    assert client.get("/api/v1/patients/").status_code == 200
    for response in (
        client.post("/api/v1/patients/", {}, format="json"),
        client.patch(detail, {"full_name": "Outro Nome"}, format="json"),
        client.post(f"{detail}deactivate/"),
        client.delete(detail),
    ):
        assert_restricted(response, "CLINIC_SUBSCRIPTION_INACTIVE", "patients")
    # O dado é do paciente: exportar não passa pela regra (o corpo vazio é que não é válido).
    assert client.post(f"{detail}export-data/", {}, format="json").status_code != 403


def test_reading_posts_and_previews_stay_open():
    for path in (
        "records/patients/1/exports/",
        "records/exports/1/retry/",
        "scheduling/appointments/check-availability/",
        "documents/templates/abc/preview/",
        "documents/branding/preview/",
    ):
        assert required_feature(method="POST", path=f"/api/v1/{path}") is None, path
    assert required_feature(method="POST", path="/api/v1/documents/generated/abc/share-link/") == "documents"


def test_every_api_route_has_a_plan_decision():
    """Módulo novo precisa entrar em GATED_MODULES ou em UNGATED_PREFIXES."""

    known = (*UNGATED_PREFIXES, *(module.prefix for module in GATED_MODULES))
    root = next(
        item for item in get_resolver().url_patterns if isinstance(item, URLResolver) and str(item.pattern) == "api/v1/"
    )
    prefixes = [str(item.pattern) for item in root.url_patterns if isinstance(item, URLResolver | URLPattern)]
    assert prefixes
    assert [prefix for prefix in prefixes if not prefix.startswith(known)] == []


def test_public_patient_routes_ignore_the_plan(clinic):
    owner, _, _ = clinic
    subscribe(owner, "essencial", has_agenda=False)
    anonymous = APIClient()
    for path in (
        "patients/registration/public/context/",
        "scheduling/telemedicine/public/exchange/",
        "public/communications/portal/request-link/",
    ):
        response = anonymous.post(f"/api/v1/{path}", {}, format="json")
        assert response.status_code not in {401, 402, 403}, (path, response.data)


def test_entitlement_tells_the_interface_what_is_open(clinic):
    owner, organization, _ = clinic
    subscribe(owner, "essencial")
    colleague = make_user("recepcao.plano@example.test", "Recepção Fictícia")
    add_member(organization, colleague, Role.RECEPTIONIST, default=True)

    data = signed_in(owner, organization).get("/api/v1/billing/entitlement/").data
    assert data["features"]["agenda"] is True
    assert data["features"]["financial"] is False
    assert data["can_change_plan"] is True
    data = signed_in(colleague, organization).get("/api/v1/billing/entitlement/").data
    assert data["features"]["financial"] is False
    assert data["can_change_plan"] is False


# --- Rotinas automáticas ----------------------------------------------------------


def test_monthly_billing_pauses_without_charging_arrears_later(clinic):
    owner, organization, patient = clinic
    today = timezone.localdate()
    monthly = MonthlySubscription.objects.create(
        organization=organization,
        therapist=owner,
        patient=patient,
        monthly_amount="100.00",
        due_day=min(today.day, 28),
        weekday=0,
        appointment_time=time(9),
        first_appointment_date=today - timedelta(days=60),
        next_billing_date=today,
        status=MonthlySubscription.Status.ACTIVE,
    )
    subscribe(owner, "essencial")
    assert bill_due_subscriptions(today=today) == 0
    monthly.refresh_from_db()
    assert monthly.next_billing_date > today
    assert monthly.status == MonthlySubscription.Status.ACTIVE

    subscribe(owner, "profissional")
    assert bill_due_subscriptions(today=today) == 0
    assert bill_due_subscriptions(today=monthly.next_billing_date) == 1


# --- Limite de pacientes ----------------------------------------------------------


def test_patient_limit_counts_the_whole_clinic(clinic):
    owner, organization, _ = clinic
    subscribe(owner, "essencial", max_patients=2)
    colleague = make_user("colega.limite@example.test", "Colega Fictício")
    add_member(organization, colleague, Role.THERAPIST, default=True)
    make_patient(organization, colleague, cpf="111.444.777-35")

    for user in (owner, colleague):
        response = signed_in(user, organization).post(
            "/api/v1/patients/",
            {"full_name": "Paciente Três Fictício", "phone": "21988887777", "therapist": user.pk},
            format="json",
        )
        assert_restricted(response, "PLAN_PATIENT_LIMIT_REACHED", "patients")
        assert response.data["error"]["details"]["used"] == 2
        assert response.data["error"]["details"]["limit"] == 2
    assert Patient.objects.count() == 2


def test_patient_deactivated_in_the_admin_frees_a_place(clinic):
    owner, organization, patient = clinic
    subscribe(owner, "essencial", max_patients=1)
    patient.deactivate()  # não preenche deleted_at
    response = signed_in(owner, organization).post(
        "/api/v1/patients/",
        {"full_name": "Paciente Novo Fictício", "phone": "21988887777", "therapist": owner.pk},
        format="json",
    )
    assert response.status_code == 201, response.data


def test_restoring_a_patient_needs_a_free_place(clinic):
    owner, organization, patient = clinic
    subscribe(owner, "essencial", max_patients=1)
    client = signed_in(owner, organization)
    assert client.post(f"/api/v1/patients/{patient.pk}/deactivate/").status_code == 200
    other = make_patient(organization, owner, cpf="111.444.777-35")
    response = client.post(f"/api/v1/patients/{patient.pk}/restore/")
    assert_restricted(response, "PLAN_PATIENT_LIMIT_REACHED", "patients")
    assert client.post(f"/api/v1/patients/{other.pk}/deactivate/").status_code == 200
    assert client.post(f"/api/v1/patients/{patient.pk}/restore/").status_code == 200


@pytest.mark.parametrize("confirm", ["false", "true"])
def test_csv_import_is_all_or_nothing(clinic, confirm):
    owner, organization, _ = clinic
    subscribe(owner, "essencial", max_patients=2)
    client = signed_in(owner, organization)

    def send(*rows):
        content = "\n".join(["full_name,cpf,birth_date", *rows])
        file = SimpleUploadedFile("pacientes.csv", content.encode(), content_type="text/csv")
        return client.post("/api/v1/patients/import-csv/", {"file": file, "confirm": confirm}, format="multipart")

    first, second = "Paciente Um Ficticio,111.444.777-35,1990-01-01", "Paciente Dois Ficticio,123.456.789-09,1990-01-01"
    response = send(first, second)
    assert_restricted(response, "PLAN_PATIENT_LIMIT_REACHED", "patients")
    assert "1 vaga" in response.data["error"]["message"]
    assert Patient.objects.count() == 1
    assert send(first).status_code == (201 if confirm == "true" else 200)


# --- Agendamento online -----------------------------------------------------------


@pytest.fixture
def booking_page(clinic):
    owner, organization, _ = clinic
    profile = save_profile(
        organization=organization,
        therapist=owner,
        data={
            "is_enabled": True,
            "confirmation_mode": OnlineBookingProfile.ConfirmationMode.AUTOMATIC,
            "offer_online": True,
            "min_notice_hours": 0,
        },
        windows=[{"weekday": day, "start_time": time(8), "end_time": time(18)} for day in range(7)],
    )

    def ask(index=0, **changes):
        slots = available_slots(profile, start_date=timezone.localdate() + timedelta(days=2))
        return APIClient().post(
            f"/api/v1/public/booking/{organization.slug}/{profile.public_id}/request/",
            {
                "start": slots[index].start.isoformat(),
                "modality": "online",
                "full_name": "Pessoa Nova Fictícia",
                "email": "pessoa-nova@example.test",
                "phone": "21977776666",
                "consent": True,
                **changes,
            },
            format="json",
        )

    return ask


def test_booking_above_the_limit_waits_for_the_clinic(clinic, booking_page):
    owner, organization, patient = clinic
    subscribe(owner, "essencial", max_patients=1)

    response = booking_page()
    assert response.status_code == 201, response.data
    assert response.data["status"] == "pending"
    booking = OnlineBookingRequest.objects.get()
    assert booking.patient_id is None
    assert Patient.objects.count() == 1
    assert not Appointment.objects.exists()
    assert InAppNotification.objects.filter(message__contains="limite de pacientes").exists()

    client = signed_in(owner, organization)
    url = f"/api/v1/scheduling/online-booking/requests/{booking.pk}/confirm/"
    assert_restricted(client.post(url), "PLAN_PATIENT_LIMIT_REACHED", "patients")
    booking.refresh_from_db()
    assert booking.status == OnlineBookingRequest.Status.PENDING

    subscribe(owner, "profissional")
    assert client.post(url).status_code == 200
    assert Patient.objects.count() == 2


def test_booking_above_the_limit_can_be_declined(clinic, booking_page):
    owner, organization, _ = clinic
    subscribe(owner, "essencial", max_patients=1)
    booking_page()
    booking = OnlineBookingRequest.objects.get()
    response = signed_in(owner, organization).post(f"/api/v1/scheduling/online-booking/requests/{booking.pk}/decline/")
    assert response.status_code == 200


def test_known_patient_still_books_at_the_limit(clinic, booking_page):
    owner, _, patient = clinic
    subscribe(owner, "essencial", max_patients=1)
    response = booking_page(email=patient.email, phone=patient.phone)
    assert response.data["status"] == "confirmed"
    assert Patient.objects.count() == 1


def test_booking_without_agenda_in_the_plan_waits_for_the_clinic(clinic, booking_page):
    owner, _, patient = clinic
    subscribe(owner, "essencial", has_agenda=False)
    response = booking_page(email=patient.email, phone=patient.phone)
    assert response.status_code == 201, response.data
    assert response.data["status"] == "pending"
    assert not Appointment.objects.exists()


# --- Armazenamento ----------------------------------------------------------------


def test_storage_limit_blocks_only_new_files(clinic):
    owner, organization, patient = clinic
    subscribe(owner, "essencial", max_storage_mb=1)
    stored = ClinicalDocument.objects.create(
        organization=organization,
        patient=patient,
        uploaded_by=owner,
        original_name="arquivo-ficticio.pdf",
        content_type="application/pdf",
        size_bytes=MEGABYTE - 10,
        checksum="0" * 64,
    )
    client = signed_in(owner, organization)
    url = f"/api/v1/records/patients/{patient.pk}/documents/"

    def send():
        file = SimpleUploadedFile("novo.pdf", b"%PDF-1.4\n" + b"0" * 50 + b"\n%%EOF", content_type="application/pdf")
        return client.post(url, {"file": file, "category": "other"}, format="multipart")

    assert_restricted(send(), "PLAN_STORAGE_LIMIT_REACHED", "storage")
    assert ClinicalDocument.objects.count() == 1
    assert client.get(url).status_code == 200

    stored.soft_delete()
    assert send().status_code == 202


def test_storage_limit_is_checked_in_the_single_upload_service(clinic):
    """Documento e anexo de evolução usam o mesmo serviço."""

    from apps.billing.services.restrictions import PlanRestriction

    owner, _, patient = clinic
    subscribe(owner, "essencial", max_storage_mb=0)
    with pytest.raises(PlanRestriction):
        create_quarantined_document(
            patient=patient,
            uploaded_by=owner,
            uploaded_file=SimpleUploadedFile("a.pdf", b"x"),
            original_name="a.pdf",
            content_type="application/pdf",
            checksum="0" * 64,
            validated_data={},
        )
