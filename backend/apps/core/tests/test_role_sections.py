"""Configurações por seção: quem vê, quem altera, e que uma não abre a outra."""

from __future__ import annotations

import pytest
from django.core.cache import cache

from apps.communications.tests.test_system_notifications import add_member, client_for, make_organization, make_user
from apps.finances.models import Supplier
from apps.organizations.models import ClinicHoliday, OrganizationMembership
from apps.organizations.permissions import (
    ROLE_CAPABILITIES,
    SECTION_CAPABILITIES,
    SECTION_ROLES,
    capabilities,
)

pytestmark = pytest.mark.django_db

Role = OrganizationMembership.Role
OW, A, T, R, F, V = Role.OWNER, Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER

# Padrão por extenso: seção -> (quem vê, quem altera).
DEFAULTS = {
    "clinic": ({OW, A, T, R, F, V}, {OW, A}),
    "bank": ({OW, A, F}, {OW, A, F}),
    "schedule": ({OW, A, T, R, F, V}, {OW, A}),
    "holidays": ({OW, A, T, R, F, V}, {OW, A}),
    "rooms": ({OW, A, T, R, V}, {OW, A}),
    "service_types": ({OW, A, T, R, F, V}, {OW, A}),
    "insurances": ({OW, A, T, R, F, V}, {OW, A}),
    "attendance": ({OW, A, T}, {OW, A}),
    "documents": ({OW, A, T, V}, {OW, A}),
    "expense_categories": ({OW, A, T, F}, {OW, A, F}),
    "suppliers": ({OW, A, T, F}, {OW, A, F}),
    "payout": ({OW, A, F}, {OW, A, F}),
    "invoice": ({OW, A, T, F}, {OW, A}),
    "online_payments": ({OW, A, T, F}, {OW, A}),
    "whatsapp": ({OW, A, T, R}, {OW, A}),
    "online_booking": ({OW, A, T, R, V}, {OW, A}),
}

# (método, rota, corpo) -> seção e ação que abrem a porta.
DOORS = {
    ("patch", "organizations/{org}/clinic/", "legal_name"): "clinic_manage",
    ("post", "organizations/{org}/clinic/logo/", None): "clinic_manage",
    ("patch", "organizations/{org}/clinic/", "grid_minutes"): "schedule_manage",
    ("patch", "organizations/{org}/clinic/", "timezone"): "schedule_manage",
    ("get", "organizations/{org}/clinic/bank/", None): "bank_view",
    ("patch", "organizations/{org}/clinic/bank/", None): "bank_manage",
    ("post", "organizations/{org}/holidays/", None): "holidays_manage",
    ("patch", "organizations/{org}/holidays/{holiday}/", None): "holidays_manage",
    ("post", "scheduling/service-types/", None): "service_types_manage",
    ("post", "scheduling/insurances/", None): "insurances_manage",
    ("get", "organizations/{org}/settings/", None): "attendance_manage",
    ("patch", "organizations/{org}/settings/", None): "attendance_manage",
    ("get", "documents/branding/", None): "documents_view",
    ("put", "documents/branding/", None): "documents_manage",
    ("post", "finances/expense-categories/", None): "expense_categories_manage",
    ("post", "finances/suppliers/", None): "suppliers_manage",
    ("get", "finances/payout-rules/", None): "payout_view",
    ("post", "finances/payout-rules/", None): "payout_manage",
    ("patch", "finances/payout-rules/settings/", None): "payout_manage",
    ("patch", "finances/invoices/settings/", None): "invoice_manage",
    ("get", "finances/invoices/settings/", None): "invoice_view",
    ("put", "finances/payment-gateway/", None): "online_payments_manage",
    ("get", "scheduling/booking-page/", None): "online_booking_view",
    ("patch", "scheduling/booking-page/", None): "online_booking_manage",
}


@pytest.fixture(autouse=True)
def _no_limits():
    cache.clear()


@pytest.fixture
def clinic():
    owner = make_user("dona.secoes@example.test", "Dona Seções")
    organization = make_organization(owner, "secoes")
    OrganizationMembership.objects.filter(organization=organization).update(role=OW)
    holiday = ClinicHoliday.objects.create(organization=organization, name="Folga", date="2026-12-24")
    supplier = Supplier.objects.create(organization=organization, name="Fornecedor fictício")
    return {"owner": owner, "organization": organization, "holiday": holiday, "supplier": supplier}


def client_as(clinic, role):
    if role == OW:
        client = client_for(clinic["owner"], clinic["organization"])
    else:
        user = make_user(f"{role}.secoes@example.test", f"Pessoa {role}")
        add_member(clinic["organization"], user, role, default=True)
        client = client_for(user, clinic["organization"])
    client.raise_request_exception = False
    return client


def knock(client, clinic, door):
    method, path, field = door
    url = "/api/v1/" + path.format(org=clinic["organization"].pk, holiday=clinic["holiday"].pk, supplier=clinic["supplier"].pk)
    # Valor inválido de propósito: passar da porta é a validação responder, sem gravar.
    body = {field: {"x": "invalido"}} if field else {}
    kind = "multipart" if path.endswith("logo/") else "json"
    response = client.get(url) if method == "get" else getattr(client, method)(url, body, format=kind)
    assert response.status_code not in {405, 500}, (door, response.status_code)
    assert path.endswith("logo/") or response.status_code != 404, door
    return response.status_code != 403


def grant(monkeypatch, role, *names, base=frozenset()):
    """Deixa o cargo só com estas permissões, como fará a edição pelo proprietário."""

    monkeypatch.setitem(capabilities.ROLE_CAPABILITIES, role, frozenset(names) | base)


AREAS = frozenset(
    {"organization.view", "finances.view", "finances.manage", "scheduling.view", "documents.view", "communications.view"}
)


def test_defaults_of_each_section():
    assert {name: (set(view), set(manage)) for name, (view, manage) in SECTION_ROLES.items()} == DEFAULTS


@pytest.mark.parametrize("role", list(Role))
def test_limits_nobody_crosses(role):
    granted = ROLE_CAPABILITIES[role] & SECTION_CAPABILITIES
    if role == OW:
        assert granted == SECTION_CAPABILITIES
    if role == V:
        assert not [name for name in granted if name.endswith("_manage")]
    for name in granted:
        if name.endswith("_manage"):  # quem altera também vê
            assert name.replace("_manage", "_view") in granted


@pytest.mark.parametrize("role", list(Role))
def test_each_door_follows_its_section(clinic, role):
    client = client_as(clinic, role)
    got = {door: knock(client, clinic, door) for door in DOORS}
    assert got == {door: f"settings.{name}" in ROLE_CAPABILITIES[role] for door, name in DOORS.items()}


@pytest.mark.parametrize("name", sorted(set(DOORS.values())))
def test_one_section_never_opens_another(clinic, monkeypatch, name):
    """Com uma única permissão, só as portas dela abrem."""

    client = client_as(clinic, F)
    grant(monkeypatch, F, f"settings.{name}", base=AREAS)
    opened = {door for door in DOORS if knock(client, clinic, door)}
    assert opened == {door for door, needed in DOORS.items() if needed == name}


@pytest.mark.parametrize("door", list(DOORS))
def test_general_permission_no_longer_opens_sections(clinic, monkeypatch, door):
    client = client_as(clinic, F)
    grant(monkeypatch, F, "organization.manage_settings", base=AREAS)
    assert knock(client, clinic, door) is False


def test_whatsapp_is_changed_only_with_its_permission(clinic, monkeypatch):
    monkeypatch.setattr("apps.communications.api.v1.permissions.communications._enforce_access", lambda user: None)
    client = client_as(clinic, F)
    for name, allowed in (("whatsapp_manage", True), ("clinic_manage", False), ("whatsapp_view", False)):
        grant(monkeypatch, F, f"settings.{name}", base=AREAS)
        assert client.get("/api/v1/communications/whatsapp/").json()["can_manage"] is allowed
        response = client.patch("/api/v1/communications/whatsapp/", {"mode": "invalido"}, format="json")
        assert response.status_code == (400 if allowed else 403)


def test_mixed_change_needs_both_sections(clinic, monkeypatch):
    client = client_as(clinic, F)
    url = f"/api/v1/organizations/{clinic['organization'].pk}/clinic/"
    both = {"legal_name": "Nova", "grid_minutes": 20}
    for name in ("clinic_manage", "schedule_manage"):
        grant(monkeypatch, F, f"settings.{name}", base=AREAS)
        assert client.patch(url, both, format="json").status_code == 403
    clinic["organization"].refresh_from_db()
    assert clinic["organization"].legal_name != "Nova"
    grant(monkeypatch, F, "settings.clinic_manage", "settings.schedule_manage", base=AREAS)
    assert client.patch(url, both, format="json").status_code == 200


def test_supplier_bank_needs_the_bank_permission(clinic, monkeypatch):
    client = client_as(clinic, F)
    url = f"/api/v1/finances/suppliers/{clinic['supplier'].pk}/bank/"
    for names, read, write in (
        (("suppliers_manage",), 403, 403),
        (("bank_view",), 200, 403),
        (("bank_manage",), 403, 403),
        (("bank_view", "bank_manage", "suppliers_manage"), 200, 200),
    ):
        grant(monkeypatch, F, *(f"settings.{name}" for name in names), base=AREAS)
        assert client.get(url).status_code == read, names
        assert client.patch(url, {}, format="json").status_code == write, names


def test_room_for_the_whole_team_needs_the_room_permission(clinic, monkeypatch):
    client = client_as(clinic, F)
    for name, code in (("rooms_manage", 201), ("clinic_manage", 400)):
        grant(monkeypatch, F, f"settings.{name}", "scheduling.manage", base=AREAS)
        response = client.post("/api/v1/scheduling/rooms/", {"name": f"Sala {name}", "therapist": None}, format="json")
        assert response.status_code == code, response.content
