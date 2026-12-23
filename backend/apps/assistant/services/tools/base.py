"""Tipos comuns às ferramentas da Lia e montagem das propostas."""

from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions.capabilities import has_capability

from ..context import PatientTokens

MAX_ROWS = 60
MAX_RANGE_DAYS = 400


class ToolError(ValueError):
    """Erro de uso da ferramenta: o texto volta para a Lia corrigir o pedido."""


@dataclass
class ToolContext:
    user: Any
    organization: Any
    membership: OrganizationMembership
    tokens: PatientTokens
    sources: set[str]
    actions: list[dict] = field(default_factory=list)

    def can(self, capability: str) -> bool:
        return has_capability(self.membership, capability)


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    parameters: dict
    run: Callable[[ToolContext, dict], str]
    source: str | None
    capability: str | None
    status: str
    is_action: bool = False

    def spec(self) -> dict:
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }


def _propose(ctx: ToolContext, *, kind: str, title: str, summary: list[str], payload: dict, target=None) -> str:
    action = {
        "id": uuid.uuid4().hex[:12],
        "kind": kind,
        "title": title,
        "summary": summary,
        "payload": payload,
        "target": target,
        "status": "proposed",
    }
    ctx.actions.append(action)
    return (
        f"Proposta criada ({title}). Ela aparece para o terapeuta como um cartão com botão "
        "Confirmar; nada foi feito ainda. Diga em uma frase o que vai acontecer se ele confirmar."
    )
