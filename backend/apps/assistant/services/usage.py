"""Registro de uso da Lia, sem conteúdo.

As rotas abrem um escopo (quem, clínica, recurso) com ``track``; cada chamada
ao provedor feita dentro dele vira uma linha em ``AssistantUsage``. Fora de
um escopo nada é gravado. Uma falha ao gravar nunca derruba a resposta.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class UsageScope:
    user_id: int | None
    organization_id: uuid.UUID | None
    feature: str
    request: uuid.UUID


_scope: ContextVar[UsageScope | None] = ContextVar("assistant_usage_scope", default=None)


@contextmanager
def track(*, user, organization, feature: str = "conversa") -> Iterator[UsageScope]:
    scope = UsageScope(
        user_id=getattr(user, "pk", None),
        organization_id=getattr(organization, "pk", None),
        feature=feature,
        request=uuid.uuid4(),
    )
    token = _scope.set(scope)
    try:
        yield scope
    finally:
        _scope.reset(token)


def _tokens(value) -> int | None:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 else None


def record(
    *,
    provider: str,
    model: str,
    status: str,
    elapsed_ms: int,
    usage: dict | None = None,
    error: str = "",
) -> None:
    scope = _scope.get()
    if scope is None:
        return
    usage = usage if isinstance(usage, dict) else {}
    try:
        from apps.assistant.models import AssistantUsage

        AssistantUsage.objects.create(
            organization_id=scope.organization_id,
            user_id=scope.user_id,
            request=scope.request,
            feature=scope.feature,
            provider=provider[:32],
            model=(model or "")[:120],
            status=status,
            error=error[:40],
            prompt_tokens=_tokens(usage.get("prompt_tokens")),
            completion_tokens=_tokens(usage.get("completion_tokens")),
            elapsed_ms=max(0, int(elapsed_ms)),
        )
    except Exception:  # noqa: BLE001 - o registro nunca pode derrubar a resposta.
        logger.warning("assistant_usage_not_recorded", exc_info=True)
