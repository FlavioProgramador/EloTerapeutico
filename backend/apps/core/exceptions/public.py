"""Erros de domínio com mensagem escrita para o usuário final.

A API só devolve ao cliente o texto de ``public_message`` (ou as mensagens de
um ``ValidationError`` do Django, que já são escritas para o usuário). Qualquer
outro erro vira uma mensagem genérica: ``str(exc)`` de uma exceção qualquer
pode carregar detalhes internos (SQL, caminhos, respostas de provedores).
"""

from __future__ import annotations

from django.core.exceptions import PermissionDenied

DEFAULT_PUBLIC_MESSAGE = "Não foi possível concluir a ação."


class PublicError(Exception):
    """Erro controlado cuja mensagem pode ser mostrada ao usuário."""

    def __init__(self, message: str = "", *args: object) -> None:
        super().__init__(message, *args)
        self.public_message = str(message) or DEFAULT_PUBLIC_MESSAGE


class PublicPermissionDenied(PublicError, PermissionDenied):
    """``PermissionDenied`` com motivo explicável ao usuário (ex.: limite do plano)."""


def public_message(exc: BaseException, fallback: str = DEFAULT_PUBLIC_MESSAGE) -> str:
    """Texto seguro para a resposta: o público declarado ou ``fallback``."""

    message = getattr(exc, "public_message", None)
    if isinstance(message, str) and message:
        return message
    messages = getattr(exc, "messages", None)  # ValidationError do Django
    if messages:
        return " ".join(str(item) for item in messages)
    return fallback
