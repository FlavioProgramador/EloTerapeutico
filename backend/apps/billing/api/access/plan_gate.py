"""Regra de plano por rota: o único lugar que diz o que cada módulo permite.

Aplicada na autenticação (``TenantSubscriptionJWTAuthentication``), depois de a
clínica ativa ser conhecida. Assim nenhuma view precisa lembrar da regra, e as
rotas públicas de pacientes, que não autenticam, ficam de fora.

Fora do plano a clínica continua lendo e baixando o que já tem; criar, editar e
excluir respondem 403. Relatórios são a exceção: só têm leitura, então a própria
leitura é o recurso, e o resumo da página inicial segue em todos os planos.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from rest_framework.permissions import SAFE_METHODS

from apps.billing.services.features import enforce_feature

API_PREFIX = "/api/v1/"


@dataclass(frozen=True, slots=True)
class GatedModule:
    prefix: str
    feature: str
    # POST que só consulta, confere ou baixa: vale como leitura.
    read_only_posts: re.Pattern[str] | None = None
    # O módulo não tem o que editar: a leitura é o recurso.
    blocks_reading: bool = False
    open_paths: frozenset[str] = frozenset()


GATED_MODULES = (
    # Em todos os planos: aqui só barra a escrita quando a assinatura da clínica não vale.
    # Exportar os dados do paciente é direito dele e continua aberto.
    GatedModule("patients/", "patients", read_only_posts=re.compile(r"^\d+/export-data/$")),
    GatedModule("finances/", "financial"),
    GatedModule("forms/", "forms"),
    GatedModule("reports/", "reports", blocks_reading=True, open_paths=frozenset({"overview/"})),
    GatedModule("documents/", "documents", read_only_posts=re.compile(r"(^|/)preview/$")),
    GatedModule(
        "records/",
        "clinical_records",
        read_only_posts=re.compile(r"^(patients/\d+/exports|exports/\d+/retry)/$"),
    ),
    GatedModule("scheduling/", "agenda", read_only_posts=re.compile(r"^appointments/check-availability/$")),
)

# Módulos com regra própria ou sem regra de plano. Um teste confere que toda rota
# da API está aqui ou em GATED_MODULES, para um módulo novo não passar despercebido.
UNGATED_PREFIXES = (
    "auth/",
    "billing/",
    "organizations/",
    "organization-invitations/",
    "communications/",  # apps.communications.services.billing
    "assistant/",  # apps.assistant.services.assistant.plan_allows
    "support/",
    "public/",
)


def required_feature(*, method: str, path: str) -> str | None:
    """Recurso do plano que esta requisição exige; ``None`` quando está liberada."""

    if not path.startswith(API_PREFIX):
        return None
    route = path[len(API_PREFIX) :]
    for module in GATED_MODULES:
        if not route.startswith(module.prefix):
            continue
        rest = route[len(module.prefix) :]
        if rest in module.open_paths:
            return None
        if method in SAFE_METHODS:
            return module.feature if module.blocks_reading else None
        if module.read_only_posts and method == "POST" and module.read_only_posts.search(rest):
            return None
        return module.feature
    return None


def enforce_plan_gate(*, request, organization, user) -> None:
    feature = required_feature(method=request.method, path=request.path)
    if feature is not None:
        enforce_feature(organization=organization, user=user, feature_key=feature)
