"""Configurações por seção: quem vê e quem altera cada uma (padrão de cada cargo).

Perfil, segurança, privacidade, aparência e Receita Saúde são da própria pessoa.
Assinatura, encerramento e equipe já têm permissão própria.

Em clínica, agenda, feriados, salas, tipos, convênios, categorias, fornecedores,
recebimento online e WhatsApp, os dados alimentam outras telas (agendar, lançar,
cobrar). Ali "ver" decide a tela de Configurações; a leitura do dado segue a
permissão da área que o usa.
"""

from __future__ import annotations

from apps.organizations.models import OrganizationMembership

_Role = OrganizationMembership.Role

_MANAGEMENT = frozenset({_Role.OWNER, _Role.ADMIN})
_FINANCE = _MANAGEMENT | {_Role.FINANCE}
_PRACTICE = _MANAGEMENT | {_Role.THERAPIST}
_EVERYONE = frozenset(_Role.values)
_AGENDA = _PRACTICE | {_Role.RECEPTIONIST, _Role.VIEWER}

# seção -> (quem vê, quem altera)
SECTION_ROLES: dict[str, tuple[frozenset[str], frozenset[str]]] = {
    "clinic": (_EVERYONE, _MANAGEMENT),
    "bank": (_FINANCE, _FINANCE),
    "schedule": (_EVERYONE, _MANAGEMENT),
    "holidays": (_EVERYONE, _MANAGEMENT),
    "rooms": (_AGENDA, _MANAGEMENT),
    "service_types": (_EVERYONE, _MANAGEMENT),
    "insurances": (_EVERYONE, _MANAGEMENT),
    "attendance": (_PRACTICE, _MANAGEMENT),
    "documents": (_PRACTICE | {_Role.VIEWER}, _MANAGEMENT),
    "expense_categories": (_PRACTICE | _FINANCE, _FINANCE),
    "suppliers": (_PRACTICE | _FINANCE, _FINANCE),
    "payout": (_FINANCE, _FINANCE),
    "invoice": (_PRACTICE | _FINANCE, _MANAGEMENT),
    "online_payments": (_PRACTICE | _FINANCE, _MANAGEMENT),
    "whatsapp": (_PRACTICE | {_Role.RECEPTIONIST}, _MANAGEMENT),
    "online_booking": (_AGENDA, _MANAGEMENT),
}

SECTION_CAPABILITIES = frozenset(
    f"settings.{section}_{action}" for section in SECTION_ROLES for action in ("view", "manage")
)


def section_capabilities_of(role: str) -> frozenset[str]:
    return frozenset(
        f"settings.{section}_{action}"
        for section, (viewers, managers) in SECTION_ROLES.items()
        for action, roles in (("view", viewers), ("manage", managers))
        if role in roles
    )
