"""Matriz centralizada de capacidades por papel."""

from __future__ import annotations

from django.db.models import Q
from rest_framework.exceptions import PermissionDenied

from apps.organizations.models import OrganizationMembership
from apps.users.models import MFADevice

from .sections import SECTION_CAPABILITIES, section_capabilities_of

CAPABILITIES = {
    "organization.view",
    "organization.update",
    "organization.manage_members",
    "organization.manage_invitations",
    "organization.manage_settings",
    "organization.manage_billing",
    "organization.transfer_ownership",
    "patients.view",
    "patients.create",
    "patients.update",
    "patients.archive",
    "patients.export",
    "scheduling.view",
    "scheduling.manage",
    "records.view",
    "records.create",
    "records.update",
    "records.export",
    "records.view_confidential",
    "finances.view",
    "finances.manage",
    "documents.view",
    "documents.manage",
    # Modelo é material da clínica; documento emitido e resposta são do paciente.
    "documents.view_issued",
    "forms.view",
    "forms.manage",
    "forms.view_answers",
    "communications.view",
    "communications.manage",
    "reports.view",
    "reports.export",
    "assistant.use",
} | SECTION_CAPABILITIES

# O que dá acesso a conteúdo clínico: define quem a clínica pode obrigar a usar o TOTP.
CLINICAL_CAPABILITIES = frozenset(
    {capability for capability in CAPABILITIES if capability.startswith("records.")}
    | {"documents.view_issued", "forms.view_answers"}
)

_AREA_CAPABILITIES: dict[str, frozenset[str]] = {
    OrganizationMembership.Role.OWNER: frozenset(CAPABILITIES),
    OrganizationMembership.Role.ADMIN: frozenset(
        CAPABILITIES
        - {
            "organization.transfer_ownership",
            "records.view_confidential",
        }
    ),
    OrganizationMembership.Role.THERAPIST: frozenset(
        {
            "organization.view",
            "patients.view",
            "patients.create",
            "patients.update",
            "patients.export",
            "scheduling.view",
            "scheduling.manage",
            "records.view",
            "records.create",
            "records.update",
            "records.export",
            "finances.view",
            "finances.manage",
            "documents.view",
            "documents.manage",
            "documents.view_issued",
            "forms.view",
            "forms.manage",
            "forms.view_answers",
            "communications.view",
            "communications.manage",
            "reports.view",
            "reports.export",
            "assistant.use",
        }
    ),
    OrganizationMembership.Role.RECEPTIONIST: frozenset(
        {
            "organization.view",
            "patients.view",
            "patients.create",
            "patients.update",
            "scheduling.view",
            "scheduling.manage",
            "communications.view",
            "communications.manage",
        }
    ),
    OrganizationMembership.Role.FINANCE: frozenset(
        {
            "organization.view",
            "patients.view",
            "finances.view",
            "finances.manage",
            "reports.view",
            "reports.export",
        }
    ),
    OrganizationMembership.Role.VIEWER: frozenset(
        {
            "organization.view",
            "patients.view",
            "scheduling.view",
            "documents.view",
            "forms.view",
            "reports.view",
        }
    ),
}

ROLE_CAPABILITIES: dict[str, frozenset[str]] = {
    role: granted | section_capabilities_of(role)
    for role, granted in _AREA_CAPABILITIES.items()
}


CLINICAL_ROLES = frozenset(role for role, granted in ROLE_CAPABILITIES.items() if granted & CLINICAL_CAPABILITIES)


def mfa_setup_pending(membership: OrganizationMembership | None) -> bool:
    """A clínica exige a verificação em duas etapas e esta pessoa ainda não ativou a sua."""

    if membership is None or not membership.is_active or membership.role not in CLINICAL_ROLES:
        return False
    if membership.organization_id is None:
        return False
    settings = getattr(membership.organization, "settings", None)
    if settings is None or not settings.require_mfa:
        return False
    return not MFADevice.objects.filter(user_id=membership.user_id, confirmed_at__isnull=False).exists()


def mfa_pending_members_q() -> Q:
    """Vínculos com acesso clínico de quem ainda não ativou a verificação em duas etapas."""

    return Q(role__in=CLINICAL_ROLES) & ~Q(user__mfa_device__confirmed_at__isnull=False)


def _role_grants(membership: OrganizationMembership | None, capability: str) -> bool:
    if capability not in CAPABILITIES or membership is None or not membership.is_active:
        return False
    return capability in ROLE_CAPABILITIES.get(membership.role, frozenset())


def has_capability(membership: OrganizationMembership | None, capability: str) -> bool:
    if not _role_grants(membership, capability):
        return False
    # O prontuário aceita qualquer clínica da pessoa, não só a ativa no pedido. A
    # exigência precisa valer aqui: trocar a clínica ativa não pode contorná-la.
    return capability not in CLINICAL_CAPABILITIES or not mfa_setup_pending(membership)


def effective_capabilities(membership: OrganizationMembership | None) -> list[str]:
    """O que esta pessoa pode nesta clínica, como a interface recebe."""

    granted = {capability for capability in CAPABILITIES if _role_grants(membership, capability)}
    if granted & CLINICAL_CAPABILITIES and mfa_setup_pending(membership):
        granted -= CLINICAL_CAPABILITIES
    return sorted(granted)


def require_capability(membership: OrganizationMembership | None, capability: str) -> None:
    if not has_capability(membership, capability):
        raise PermissionDenied("Você não possui permissão para executar esta ação.")


def capability_q(capability: str) -> Q:
    """Vínculos cujo cargo tem a permissão, para consultas que cruzam clínicas."""

    allowed = Q(role__in=[role for role, granted in ROLE_CAPABILITIES.items() if capability in granted])
    if capability not in CLINICAL_CAPABILITIES:
        return allowed
    return allowed & (
        Q(organization__settings__isnull=True)
        | Q(organization__settings__require_mfa=False)
        | Q(user__mfa_device__confirmed_at__isnull=False)
    )
