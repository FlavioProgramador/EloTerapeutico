"""O cargo na clínica só é comparado em ``organizations/permissions``. Esta trava mantém assim."""

from __future__ import annotations

import ast
from collections import Counter
from pathlib import Path

import pytest

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import (
    ALL,
    NONE,
    OWN,
    ROLE_SCOPES,
    effective_capabilities,
    is_limited,
    is_management,
    is_owner,
    is_professional,
    practices,
    scope_for,
    scope_q,
)

APPS = Path(__file__).resolve().parents[2]
Role = OrganizationMembership.Role
ROLE_NAMES = {"OWNER", "ADMIN", "THERAPIST", "RECEPTIONIST", "FINANCE", "VIEWER"}

# Quem grava ou administra o próprio cargo (convite, criação, transferência, reparo).
WRITES_ROLES = {
    "billing/api/public/views/registration.py",
    "organizations/api/v1/serializers.py",
    "organizations/management/commands/audit_tenant_integrity.py",
    "organizations/management/commands/backfill_organizations.py",
    "organizations/management/commands/repair_tenant_integrity.py",
    "organizations/services/invitations.py",
    "organizations/services/memberships.py",
    "organizations/services/organizations.py",
}

# Papel antigo da conta (``User.role``), anterior às clínicas. Trocar muda acesso, então
# fica para uma decisão própria; a contagem é exata (diminuiu, atualize).
ACCOUNT_ROLE = {
    "billing/api/public/views/registration.py": 1,
    "billing/api/v1/permissions/subscriptions.py": 1,
    "billing/services/entitlements.py": 1,
    "core/admin/dashboard.py": 1,
    "finances/integrations/scheduling.py": 2,
    "finances/services/financial_transactions.py": 1,
    "finances/services/monthly_subscriptions.py": 1,
    "patients/actions/dashboard.py": 1,
    "patients/actions/forms.py": 3,
    "patients/actions/imports.py": 1,
    "patients/actions/invites.py": 1,
    "patients/api/permissions.py": 4,
    "patients/api/serializers/form_serializers.py": 1,
    "patients/api/serializers/legacy_serializers.py": 2,
    "patients/api/serializers/workspace_serializers.py": 4,
    "patients/api/views/legacy_views.py": 8,
    "patients/api/views/reminder_view.py": 2,
    "records/api/evolution_views.py": 2,
    "records/api/serializers/evolution_flow_serializers.py": 1,
    "records/api/views/clinical_views.py": 7,
    "records/api/views/secure_export_views.py": 3,
    "records/permissions/clinical_templates.py": 2,
    "records/services/evolution_security.py": 1,
    "records/services/evolutions.py": 1,
    "scheduling/api/serializers/availability.py": 1,
    "scheduling/selectors/users.py": 3,
    "users/models.py": 3,
    "users/permissions.py": 6,
    "users/services/settings.py": 1,
}
ACCOUNT_FLAGS = {"is_therapist", "is_secretary", "is_admin_role"}


def sources():
    for path in APPS.rglob("*.py"):
        name = path.relative_to(APPS).as_posix()
        if "/tests/" in name or "/migrations/" in name or name.startswith("organizations/permissions/"):
            continue
        yield name, ast.parse(path.read_text(encoding="utf-8"))


def reads_membership_role(node) -> bool:
    """``Role.X`` de um vínculo ou ``membership.role`` em comparação."""

    if isinstance(node, ast.Attribute) and node.attr in ROLE_NAMES:
        # ``User.Role.X`` é o papel antigo da conta, contado à parte.
        return ast.unparse(node.value) in {"OrganizationMembership.Role", "Membership.Role"}
    if isinstance(node, ast.Compare):
        sides = [node.left, *node.comparators]
        return any(
            isinstance(side, ast.Attribute) and side.attr == "role" and "membership" in ast.unparse(side.value).lower()
            for side in sides
        )
    if isinstance(node, ast.keyword) and node.arg in {"role", "role__in"} and isinstance(node.value, (ast.Constant, ast.List)):
        return any(
            isinstance(item, ast.Constant) and str(item.value).upper() in ROLE_NAMES - {"THERAPIST", "ADMIN"}
            for item in ast.walk(node.value)
        )
    return False


def reads_account_role(node) -> bool:
    if isinstance(node, ast.Attribute):
        text = ast.unparse(node)
        return node.attr in ACCOUNT_FLAGS or ".Role." in text and text.startswith(("User.", "self.Role."))
    return isinstance(node, ast.Constant) and node.value in ACCOUNT_FLAGS


def test_membership_role_is_compared_in_a_single_place():
    found = {name for name, tree in sources() for node in ast.walk(tree) if reads_membership_role(node)}
    assert found - WRITES_ROLES == set(), "use has_capability, scope_for ou is_limited"


def test_old_account_role_does_not_spread():
    found = Counter(name for name, tree in sources() for node in ast.walk(tree) if reads_account_role(node))
    assert dict(found) == ACCOUNT_ROLE, "o papel da conta não decide acesso na clínica"


def test_the_lock_catches_the_old_ways():
    for code in (
        "membership.role == OrganizationMembership.Role.THERAPIST",
        "request.organization_membership.role in roles",
        "members.filter(role='owner')",
    ):
        assert any(reads_membership_role(node) for node in ast.walk(ast.parse(code))), code
    assert any(reads_account_role(node) for node in ast.walk(ast.parse("request.user.is_therapist")))


# Alcance de cada cargo, escrito por extenso: mudar aqui muda quem vê registros de quem.
#                          proprietário admin terapeuta recepção financeiro leitura
SCOPES = {
    "patients":                 (ALL, ALL, OWN, ALL, ALL, ALL),
    "patients.care":            (ALL, ALL, OWN, NONE, ALL, ALL),
    "patients.manage":          (ALL, ALL, OWN, NONE, NONE, NONE),
    "scheduling":               (ALL, ALL, OWN, ALL, ALL, ALL),
    "finances":                 (ALL, ALL, OWN, NONE, ALL, NONE),
    "payouts":                  (ALL, ALL, OWN, ALL, ALL, ALL),
    "documents":                (ALL, ALL, OWN, NONE, NONE, ALL),
    "forms":                    (ALL, ALL, OWN, NONE, NONE, ALL),
    "communications":           (ALL, ALL, OWN, ALL, ALL, ALL),
    "communications.templates": (ALL, ALL, OWN, NONE, NONE, NONE),
    "reports":                  (ALL, ALL, OWN, ALL, ALL, ALL),
}  # fmt: skip
ORDER = (Role.OWNER, Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER)


def member(role, status=OrganizationMembership.Status.ACTIVE):
    return OrganizationMembership(role=role, status=status)


@pytest.mark.parametrize("area", sorted(ROLE_SCOPES))
def test_scope_of_each_role(area):
    assert tuple(scope_for(member(role), area) for role in ORDER) == SCOPES[area]
    for scope in (ALL, OWN, NONE):
        assert set(scope_q(area, scope).children[0][1]) == {
            role for role, expected in zip(ORDER, SCOPES[area], strict=True) if expected == scope
        }


def test_traits_of_each_role():
    def who(trait):
        return {role for role in ORDER if trait(member(role))}

    assert who(practices) == {Role.OWNER, Role.ADMIN, Role.THERAPIST}
    assert who(is_management) == {Role.OWNER, Role.ADMIN}
    assert who(is_professional) == {Role.OWNER, Role.THERAPIST}
    assert who(is_owner) == {Role.OWNER}


@pytest.mark.parametrize("status", ["invited", "suspended", "revoked"])
@pytest.mark.parametrize("role", ORDER)
def test_inactive_or_missing_member_never_reaches_the_clinic(role, status):
    for person in (member(role, status), None):
        assert effective_capabilities(person) == []
        for area in ROLE_SCOPES:
            assert scope_for(person, area) == NONE
            assert is_limited(person, area)


def test_unknown_area_is_an_error():
    with pytest.raises(KeyError):
        scope_for(member(Role.OWNER), "inexistente")
