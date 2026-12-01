"""Chaves de rate limit baseadas no IP real do cliente."""

from __future__ import annotations

from apps.audit.services.request_context import client_ip


def client_ip_key(group: str, request) -> str:
    """Substitui ``key="ip"`` do django-ratelimit.

    ``key="ip"`` usa ``REMOTE_ADDR``, que atrás do BFF é sempre o servidor
    Next.js e transforma o limite por cliente num limite global. Esta chave usa
    o IP repassado pelo BFF autenticado ou por um proxy confiável.
    """

    return client_ip(request) or "unknown"


__all__ = ["client_ip_key"]
