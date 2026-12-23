"""Exceções de domínio do módulo de documentos."""

from apps.core.public_errors import PublicError


class DocumentDomainError(PublicError):
    """Erro de domínio seguro para exposição controlada pela API."""
