"""Alcance e características por cargo: o único lugar que compara o cargo na clínica.

``has_capability`` responde se a pessoa pode; ``scope_for`` responde sobre quais
registros. Alcance sozinho não autoriza: as duas perguntas são independentes.
"""

from __future__ import annotations

from django.db.models import Q

from apps.organizations.models import OrganizationMembership

Role = OrganizationMembership.Role

NONE, OWN, ALL = "none", "own", "all"

_EVERYONE_ELSE_ALL = {role: OWN if role == Role.THERAPIST else ALL for role in Role.values}


def _only(*roles: str) -> dict[str, str]:
    """Toda a clínica para os cargos citados, o próprio para o terapeuta, nada para o resto."""

    return {role: ALL if role in roles else OWN if role == Role.THERAPIST else NONE for role in Role.values}


ROLE_SCOPES: dict[str, dict[str, str]] = {
    "patients": _EVERYONE_ELSE_ALL,
    # Abrir o paciente fora das rotas administrativas (prontuário, convites).
    "patients.care": _only(Role.OWNER, Role.ADMIN, Role.FINANCE, Role.VIEWER),
    "patients.manage": _only(Role.OWNER, Role.ADMIN),
    "scheduling": _EVERYONE_ELSE_ALL,
    "finances": _only(Role.OWNER, Role.ADMIN, Role.FINANCE),
    "payouts": _EVERYONE_ELSE_ALL,
    "documents": _only(Role.OWNER, Role.ADMIN, Role.VIEWER),
    "forms": _only(Role.OWNER, Role.ADMIN, Role.VIEWER),
    "communications": _EVERYONE_ELSE_ALL,
    "communications.templates": _only(Role.OWNER, Role.ADMIN),
    "reports": _EVERYONE_ELSE_ALL,
}

# Características do cargo, não permissões: continuam fixas quando a clínica edita permissões.
PRACTICING_ROLES = frozenset({Role.OWNER, Role.ADMIN, Role.THERAPIST})
MANAGEMENT_ROLES = frozenset({Role.OWNER, Role.ADMIN})
FRONT_DESK_ROLES = frozenset({Role.OWNER, Role.ADMIN, Role.RECEPTIONIST})
# Profissional que tem perfil e plano próprios (o administrador não precisa atender).
PROFESSIONAL_ROLES = frozenset({Role.OWNER, Role.THERAPIST})


def scope_for(membership: OrganizationMembership | None, area: str) -> str:
    """``none``, ``own`` ou ``all``. Área desconhecida é erro de programação, não "sem acesso"."""

    scopes = ROLE_SCOPES[area]
    if membership is None or membership.status != OrganizationMembership.Status.ACTIVE:
        return NONE
    return scopes.get(membership.role, NONE)


def effective_scopes(membership: OrganizationMembership | None) -> dict[str, str]:
    """O alcance desta pessoa em cada área, como a interface recebe."""

    return {area: scope_for(membership, area) for area in sorted(ROLE_SCOPES)}


def is_limited(membership: OrganizationMembership | None, area: str) -> bool:
    """Não alcança a clínica toda: quem chama deve filtrar pelo próprio profissional.

    Na dúvida (sem vínculo, sem alcance) responde sim, para nunca abrir a clínica toda.
    """

    return scope_for(membership, area) != ALL


def scope_q(area: str, *scopes: str) -> Q:
    """Vínculos cujo cargo tem um destes alcances, para consultas que cruzam clínicas."""

    return Q(role__in=[role for role, scope in ROLE_SCOPES[area].items() if scope in scopes])


def practicing_q() -> Q:
    """Vínculos de quem atende."""

    return Q(role__in=PRACTICING_ROLES)


def front_desk_q() -> Q:
    """Vínculos de quem cuida da agenda da clínica e recebe os avisos dela."""

    return Q(role__in=FRONT_DESK_ROLES)


def owner_q() -> Q:
    return Q(role=Role.OWNER)


def practices(membership: OrganizationMembership | None) -> bool:
    return membership is not None and membership.role in PRACTICING_ROLES


def is_owner(membership: OrganizationMembership | None) -> bool:
    return membership is not None and membership.role == Role.OWNER


def is_management(membership: OrganizationMembership | None) -> bool:
    return membership is not None and membership.role in MANAGEMENT_ROLES


def is_professional(membership: OrganizationMembership | None) -> bool:
    return membership is not None and membership.role in PROFESSIONAL_ROLES
