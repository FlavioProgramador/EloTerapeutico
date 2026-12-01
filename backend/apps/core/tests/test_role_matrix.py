"""O que cada cargo pode fazer, rota por rota. Mudou aqui, mudou o acesso a dados de pacientes."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.request import ForcedAuthentication

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.authentication import TenantSubscriptionJWTAuthentication
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions.capabilities import CAPABILITIES, ROLE_CAPABILITIES
from apps.organizations.services.tenant_context import resolve_request_organization
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db

Role = OrganizationMembership.Role
ALL = (Role.OWNER, Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER)
CLINICAL = {Role.OWNER, Role.ADMIN, Role.THERAPIST}
MANAGEMENT = {Role.OWNER, Role.ADMIN}

# rota -> cargos que passam da porta (qualquer resposta que não seja 403).
READ = {
    "patients/": set(ALL),
    "patients/export-csv/": CLINICAL,
    "scheduling/appointments/": set(ALL) - {Role.FINANCE},
    "scheduling/online-booking/profile/": set(ALL) - {Role.FINANCE},
    "finances/": CLINICAL | {Role.FINANCE},
    "finances/invoices/?month=2026-11": CLINICAL | {Role.FINANCE},
    "finances/payouts/?month=2026-11": CLINICAL | {Role.FINANCE},
    "finances/payout-rules/": MANAGEMENT | {Role.FINANCE},
    "finances/payment-gateway/": CLINICAL | {Role.FINANCE},
    "documents/templates/": CLINICAL | {Role.VIEWER},
    "forms/templates/": CLINICAL | {Role.VIEWER},
    "communications/": CLINICAL | {Role.RECEPTIONIST},
    "communications/preferences/": CLINICAL | {Role.RECEPTIONIST},
    "reports/appointments/": CLINICAL | {Role.FINANCE, Role.VIEWER},
    "reports/financial/": CLINICAL | {Role.FINANCE},
    "reports/export/?type=appointments": CLINICAL | {Role.FINANCE},
    "assistant/conversations/": CLINICAL,
    "assistant/briefing/": CLINICAL,
    "organizations/{org}/members/": MANAGEMENT,
    "organizations/{org}/clinic/": set(ALL),
    "organizations/{org}/clinic/bank/": MANAGEMENT | {Role.FINANCE},
    "organizations/{org}/closure/": {Role.OWNER},
}

WRITE = {
    ("post", "patients/"): CLINICAL | {Role.RECEPTIONIST},
    ("post", "patients/{patient}/export-data/"): CLINICAL,
    ("post", "finances/"): CLINICAL | {Role.FINANCE},
    ("post", "documents/templates/"): CLINICAL,
    ("post", "forms/"): CLINICAL,
    ("post", "assistant/chat/"): CLINICAL,
    ("post", "assistant/chat/stream/"): CLINICAL,
    ("patch", "organizations/{org}/clinic/"): MANAGEMENT,
    ("patch", "organizations/{org}/clinic/bank/"): MANAGEMENT | {Role.FINANCE},
    ("patch", "finances/invoices/settings/"): MANAGEMENT,
    ("post", "scheduling/insurances/"): MANAGEMENT,
    ("post", "organizations/{org}/holidays/"): MANAGEMENT,
    ("put", "finances/payment-gateway/"): MANAGEMENT,
}


@pytest.fixture(autouse=True)
def _no_limits(settings):
    cache.clear()
    settings.ASSISTANT_REQUIRE_PLAN_FEATURE = False


@pytest.fixture(autouse=True)
def _clinic_context(monkeypatch):
    """``force_authenticate`` pula a autenticação que define a clínica ativa; aqui ela vale."""

    def authenticate(self, request):
        required = not request.path.startswith(TenantSubscriptionJWTAuthentication.OPTIONAL_TENANT_PREFIXES)
        resolve_request_organization(request=request, user=self.force_user, required=required)
        return self.force_user, self.force_token

    monkeypatch.setattr(ForcedAuthentication, "authenticate", authenticate)


@pytest.fixture
def clinic():
    owner = make_user("dona.matriz@example.test", "Dona Matriz")
    organization = make_organization(owner, "matriz")
    OrganizationMembership.objects.filter(organization=organization).update(role=Role.OWNER)
    return {"owner": owner, "organization": organization, "patient": make_patient(organization, owner)}


def client_as(clinic, role):
    if role == Role.OWNER:
        client = client_for(clinic["owner"], clinic["organization"])
    else:
        user = make_user(f"{role}.matriz@example.test", f"Pessoa {role}")
        add_member(clinic["organization"], user, role, default=True)
        client = client_for(user, clinic["organization"])
    client.raise_request_exception = False
    return client


def address(clinic, path):
    return "/api/v1/" + path.format(org=clinic["organization"].pk, patient=clinic["patient"].pk)


@pytest.mark.parametrize("role", ALL)
def test_reading(clinic, role):
    client = client_as(clinic, role)
    got, expected = {}, {}
    for path, allowed in READ.items():
        status = client.get(address(clinic, path)).status_code
        assert status < 500, (path, status)
        got[path], expected[path] = status != 403, role in allowed
    assert got == expected


@pytest.mark.parametrize("role", ALL)
def test_writing(clinic, role):
    client = client_as(clinic, role)
    got, expected = {}, {}
    for (method, path), allowed in WRITE.items():
        # Corpo vazio: passar da porta é a validação responder, não o 403.
        status = getattr(client, method)(address(clinic, path), {}, format="json").status_code
        got[path], expected[path] = status != 403, role in allowed
    assert got == expected


def test_matrix_uses_only_known_capabilities():
    assert set(ROLE_CAPABILITIES) == set(ALL)
    for role, capabilities in ROLE_CAPABILITIES.items():
        assert capabilities <= CAPABILITIES, role


def test_viewer_never_changes_anything():
    assert all(item.endswith((".view", "_view")) for item in ROLE_CAPABILITIES[Role.VIEWER])


@pytest.mark.parametrize("role", [Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER])
def test_records_are_for_who_practices(role):
    assert not [item for item in ROLE_CAPABILITIES[role] if item.startswith("records.")]


@pytest.mark.parametrize("role", [Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER])
@pytest.mark.parametrize("account_role", [User.Role.THERAPIST, User.Role.ADMIN])
def test_old_account_role_does_not_open_records(clinic, role, account_role):
    """O papel da conta (terapeuta, por padrão no cadastro) não dá acesso ao prontuário da clínica."""

    client = client_as(clinic, role)
    User.objects.filter(email=f"{role}.matriz@example.test").update(role=account_role)
    data = client.get(address(clinic, "patients/{patient}/dashboard/")).json()
    assert data["can_access_records"] is False
    assert data["latest_evolution"] is None and data["recent_documents"] == []
    assert "masked_cpf" not in data["patient"]


@pytest.mark.parametrize("role", [Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER])
def test_only_who_practices_imports_patients(clinic, role):
    """Importar põe a própria pessoa como responsável pelos pacientes."""

    assert client_as(clinic, role).post(address(clinic, "patients/import-csv/"), {}).status_code == 403


@pytest.mark.parametrize("role", ALL)
def test_summary_shows_money_only_to_who_sees_finances(clinic, role):
    data = client_as(clinic, role).get(address(clinic, "patients/{patient}/summary/"))
    if data.status_code == 200:
        sees = "finances.view" in ROLE_CAPABILITIES[role]
        assert (data.json()["total_paid"] is not None) == sees


@pytest.mark.parametrize("role", ALL)
def test_assistant_tells_whether_the_role_may_use_it(clinic, role):
    data = client_as(clinic, role).get(address(clinic, "assistant/status/")).json()
    assert data["role_allowed"] is (role in CLINICAL)
    assert bool(data["sources"]) is (role in CLINICAL)
    if role not in CLINICAL:
        assert data["allowed"] is False


def test_online_booking_profile_without_a_record_is_empty(clinic):
    response = client_as(clinic, Role.OWNER).get(address(clinic, "scheduling/online-booking/profile/"))
    assert response.status_code == 200
    assert response.json()["windows"] == [] and response.json()["public_id"] is None


def test_preferences_list_follows_the_patients_one_can_open(clinic):
    from apps.communications.services import get_or_create_preference

    get_or_create_preference(clinic["owner"], clinic["patient"], organization=clinic["organization"])
    url = address(clinic, "communications/preferences/")
    assert len(client_as(clinic, Role.OWNER).get(url).json()) == 1
    colleague = client_as(clinic, Role.THERAPIST)
    assert colleague.get(url).json() == []
    one = address(clinic, "communications/preferences/patient/{patient}/")
    assert colleague.get(one).status_code == 404
    assert colleague.patch(one, {"allow_email": False}, format="json").status_code == 404


def test_therapist_of_another_patient_cannot_confirm_sessions(clinic):
    start = timezone.now() + timedelta(days=1)
    appointment = Appointment.objects.create(
        organization=clinic["organization"],
        patient=clinic["patient"],
        therapist=clinic["owner"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=100,
    )
    client = client_as(clinic, Role.THERAPIST)
    assert client.post(f"/api/v1/scheduling/appointments/{appointment.pk}/confirm/").status_code == 404


@pytest.mark.parametrize("role", ALL)
def test_screen_receives_the_effective_capabilities(clinic, role):
    client = client_as(clinic, role)
    expected = sorted(ROLE_CAPABILITIES[role])
    context = client.get(address(clinic, "organizations/context/")).json()
    assert context["active_membership"]["capabilities"] == expected
    activated = client.post(address(clinic, "organizations/{org}/activate/"), {}, format="json").json()
    assert activated["membership"]["capabilities"] == expected
