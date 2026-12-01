"""Matriz centralizada de capacidades por papel."""

from __future__ import annotations

from django.db.models import Q
from rest_framework.exceptions import PermissionDenied

from apps.organizations.models import OrganizationMembership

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


def has_capability(membership: OrganizationMembership | None, capability: str) -> bool:
    if capability not in CAPABILITIES or membership is None or not membership.is_active:
        return False
    return capability in ROLE_CAPABILITIES.get(membership.role, frozenset())


def effective_capabilities(membership: OrganizationMembership | None) -> list[str]:
    """O que esta pessoa pode nesta clínica, como a interface recebe."""

    return sorted(capability for capability in CAPABILITIES if has_capability(membership, capability))


def require_capability(membership: OrganizationMembership | None, capability: str) -> None:
    if not has_capability(membership, capability):
        raise PermissionDenied("Você não possui permissão para executar esta ação.")


def capability_q(capability: str) -> Q:
    """Vínculos cujo cargo tem a permissão, para consultas que cruzam clínicas."""

    return Q(role__in=[role for role, granted in ROLE_CAPABILITIES.items() if capability in granted])
