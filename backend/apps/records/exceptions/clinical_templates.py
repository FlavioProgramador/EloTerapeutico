"""Exceções de domínio para templates clínicos."""

from apps.core.public_errors import PublicError


class ClinicalTemplateDomainError(PublicError):
    """Erro controlado do domínio de templates clínicos."""


class InvalidClinicalTemplateAction(ClinicalTemplateDomainError):
    """Ação solicitada não é suportada pelo template clínico."""


__all__ = ["ClinicalTemplateDomainError", "InvalidClinicalTemplateAction"]
