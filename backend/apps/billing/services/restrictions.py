"""Recusas por plano: uma exceção só, com código estável para a interface.

Herda de ``PermissionDenied``: em qualquer view a API responde 403, sem
tradução em cada módulo. A tela decide pelo ``code``, nunca pelo texto.
"""

from __future__ import annotations

from apps.core.public_errors import PublicPermissionDenied

PLAN_FEATURE_REQUIRED = "PLAN_FEATURE_REQUIRED"
PLAN_PATIENT_LIMIT_REACHED = "PLAN_PATIENT_LIMIT_REACHED"
PLAN_STORAGE_LIMIT_REACHED = "PLAN_STORAGE_LIMIT_REACHED"
# Quem trabalha na clínica entrou com a própria assinatura, mas a da dona não vale mais.
CLINIC_SUBSCRIPTION_INACTIVE = "CLINIC_SUBSCRIPTION_INACTIVE"


class PlanRestriction(PublicPermissionDenied):
    """O plano da clínica não permite a ação. Nenhum dado é alterado."""

    def __init__(self, message: str, *, code: str, **details: object) -> None:
        super().__init__(message)
        self.default_code = code
        self.public_details = {key: value for key, value in details.items() if value is not None}
