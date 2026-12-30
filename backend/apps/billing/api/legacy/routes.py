"""Configuração da janela de compatibilidade do prefixo antigo de Billing."""

from __future__ import annotations

import os

from django.conf import settings

_TRUE_VALUES = {"1", "true", "yes", "on"}


def legacy_billing_route_enabled() -> bool:
    """``/api/billing/`` só existe se for ligada de propósito; valor inválido não a liga."""

    configured = getattr(settings, "BILLING_LEGACY_ROUTE_ENABLED", None)
    if configured is not None:
        return bool(configured)

    raw_value = os.getenv(
        "BILLING_LEGACY_ROUTE_ENABLED",
        "",
    ).strip().lower()
    return raw_value in _TRUE_VALUES


__all__ = ["legacy_billing_route_enabled"]
