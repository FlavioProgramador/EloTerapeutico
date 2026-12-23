from __future__ import annotations

from django.conf import settings
from django.db.models import Sum

from apps.billing.models import Subscription
from apps.billing.services.entitlements import (
    EntitlementDecision,
    get_entitlement,
    get_organization_entitlement,
    has_admin_bypass,
    plan_holder,
)
from apps.billing.services.restrictions import (
    CLINIC_SUBSCRIPTION_INACTIVE,
    PLAN_FEATURE_REQUIRED,
    PLAN_PATIENT_LIMIT_REACHED,
    PLAN_STORAGE_LIMIT_REACHED,
    PlanRestriction,
)

FEATURE_FIELD_MAP = {
    "agenda": "has_agenda",
    "patients": "has_patients",
    "clinical_records": "has_clinical_records",
    "financial": "has_financial",
    "documents": "has_documents",
    "forms": "has_forms",
    "reports": "has_reports",
    "ai": "has_ai",
}

FEATURE_LABELS = {
    "agenda": "Agenda",
    "patients": "Pacientes",
    "clinical_records": "Prontuário",
    "financial": "Financeiro",
    "documents": "Documentos",
    "forms": "Formulários",
    "reports": "Relatórios",
    "ai": "IA",
}

MEGABYTE = 1024 * 1024


def get_current_subscription(user):
    return get_entitlement(user).subscription


def is_subscription_usable(subscription: Subscription | None) -> bool:
    if not subscription:
        return False
    return bool(subscription.has_access)


def has_feature(user, feature_key: str) -> bool:
    if has_admin_bypass(user):
        return True

    field_name = FEATURE_FIELD_MAP.get(feature_key)
    if not field_name:
        return False

    entitlement = get_entitlement(user)
    if not entitlement.allowed or not entitlement.subscription:
        return False

    # Pacientes são uma função-base do produto e devem existir em todos os
    # planos pagos e durante o teste gratuito. Limites quantitativos continuam
    # sendo aplicados separadamente quando estiverem configurados no plano.
    if feature_key == "patients":
        return True

    return bool(getattr(entitlement.subscription.plan, field_name, False))


def can_use_feature(user, feature_key: str) -> bool:
    return has_feature(user, feature_key)


def get_plan_limits(user) -> dict[str, int | None]:
    if has_admin_bypass(user):
        return {"max_patients": None, "max_storage_mb": None}

    entitlement = get_entitlement(user)
    if not entitlement.allowed or not entitlement.subscription:
        return {"max_patients": 0, "max_storage_mb": 0}

    return {
        "max_patients": entitlement.subscription.plan.max_patients,
        "max_storage_mb": entitlement.subscription.plan.max_storage_mb,
    }


def _limits_apply(entitlement: EntitlementDecision) -> bool:
    """Sem cobrança obrigatória (desenvolvimento e testes), só vale o plano de quem tem um."""

    return entitlement.subscription is not None or bool(
        getattr(settings, "BILLING_REQUIRE_SUBSCRIPTION", True)
    )


def _inactive_clinic(entitlement: EntitlementDecision, **details: object) -> PlanRestriction:
    return PlanRestriction(
        "A assinatura da clínica não está ativa. Os dados continuam disponíveis para leitura.",
        code=CLINIC_SUBSCRIPTION_INACTIVE,
        reason=entitlement.code,
        **details,
    )


def _entitlement_for(organization, user) -> EntitlementDecision:
    decision = get_organization_entitlement(organization) if organization is not None else None
    return decision or get_entitlement(user)


# --- Recursos do plano ------------------------------------------------------------


def plan_lacks_feature(organization, feature_key: str) -> bool:
    """A clínica tem um plano em vigor e ele não inclui o recurso?

    Usado pelas rotinas automáticas. Assinatura vencida não entra aqui: o acesso
    a ela é tratado no login, e um atraso não deve parar o que já estava rodando.
    """

    entitlement = get_organization_entitlement(organization)
    if entitlement is None or not entitlement.allowed or entitlement.subscription is None:
        return False
    return not getattr(entitlement.subscription.plan, FEATURE_FIELD_MAP[feature_key])


def enforce_feature(*, organization, user, feature_key: str) -> None:
    """Recusa a ação quando o plano da clínica (o da dona) não inclui o recurso."""

    if has_admin_bypass(user):
        return
    entitlement = _entitlement_for(organization, user)
    if not _limits_apply(entitlement):
        return
    if not entitlement.allowed:
        raise _inactive_clinic(entitlement, feature=feature_key)
    # Pacientes são função-base de todos os planos (ver ``has_feature``).
    subscription = entitlement.subscription
    if (
        feature_key == "patients"
        or subscription is None
        or getattr(subscription.plan, FEATURE_FIELD_MAP[feature_key])
    ):
        return
    label = FEATURE_LABELS[feature_key]
    raise PlanRestriction(
        f"O plano {subscription.plan.name} não inclui {label}. Faça upgrade para usar este recurso.",
        code=PLAN_FEATURE_REQUIRED,
        feature=feature_key,
        plan=subscription.plan.name,
    )


def access_summary(*, organization, user) -> dict[str, object]:
    """O que a interface precisa saber do plano da clínica ativa."""

    features = {}
    for key in FEATURE_FIELD_MAP:
        try:
            enforce_feature(organization=organization, user=user, feature_key=key)
        except PlanRestriction:
            features[key] = False
        else:
            features[key] = True
    holder = plan_holder(organization) if organization is not None else user
    return {"features": features, "can_change_plan": holder == user}


# --- Limites do plano -------------------------------------------------------------


def _covered_organizations(holder):
    """Clínicas cobertas pela mesma assinatura: o limite é do plano, não de cada clínica."""

    from apps.organizations.models import Organization

    candidates = Organization.objects.filter(memberships__user=holder) | Organization.objects.filter(
        created_by=holder
    )
    return [item for item in candidates.distinct() if plan_holder(item) == holder]


def _lock_holder(holder) -> None:
    """Conta e gravação sob o mesmo cadeado: dois cadastros não ocupam a mesma vaga."""

    from apps.users.models import User

    User.objects.select_for_update().filter(pk=holder.pk).first()


def patient_usage(organization) -> tuple[int, int | None]:
    """Pacientes ativos cobertos pelo plano da clínica e o limite (``None`` é sem limite)."""

    from apps.patients.models import Patient

    holder = plan_holder(organization)
    entitlement = get_organization_entitlement(organization)
    organizations = _covered_organizations(holder) if holder else [organization]
    # ``Patient.deactivate`` (admin) desativa sem preencher ``deleted_at``: vale o ``is_active``.
    used = Patient.objects.filter(organization__in=organizations, is_active=True).count()
    subscription = entitlement.subscription if entitlement else None
    return used, subscription.plan.max_patients if subscription else None


def enforce_patient_limit(organization, *, adding: int = 1) -> None:
    """Recusa ``adding`` pacientes novos acima do plano. Chame na transação da gravação."""

    holder = plan_holder(organization)
    entitlement = get_organization_entitlement(organization)
    if holder is None or entitlement is None or not _limits_apply(entitlement):
        return
    if not entitlement.allowed:
        raise _inactive_clinic(entitlement, feature="patients")
    subscription = entitlement.subscription
    if (
        subscription is None
        or subscription.plan.max_patients is None
        or not getattr(settings, "BILLING_ENFORCE_PATIENT_LIMITS", True)
    ):
        return

    _lock_holder(holder)
    used, limit = patient_usage(organization)
    if limit is None or used + adding <= limit:
        return
    free = max(limit - used, 0)
    message = f"Limite de pacientes do plano {subscription.plan.name} atingido ({used}/{limit})."
    if free:
        message = (
            f"O plano {subscription.plan.name} permite {limit} pacientes ativos e só há mais "
            f"{free} {'vaga' if free == 1 else 'vagas'}."
        )
    raise PlanRestriction(
        f"{message} Faça upgrade ou desative cadastros para continuar.",
        code=PLAN_PATIENT_LIMIT_REACHED,
        feature="patients",
        plan=subscription.plan.name,
        used=used,
        limit=limit,
    )


def storage_used_bytes(organizations) -> int:
    """Arquivos clínicos guardados. Excluídos e recusados pelo antivírus não contam."""

    from apps.records.treatment_models import ClinicalDocument

    return (
        ClinicalDocument.objects.filter(organization__in=organizations, deleted_at__isnull=True)
        .exclude(scan_status=ClinicalDocument.ScanStatus.INFECTED)
        .aggregate(total=Sum("size_bytes"))["total"]
        or 0
    )


def enforce_storage_limit(organization, *, adding: int) -> None:
    """Recusa um arquivo novo acima do plano. Os que já existem continuam disponíveis."""

    holder = plan_holder(organization)
    entitlement = get_organization_entitlement(organization)
    if holder is None or entitlement is None or not _limits_apply(entitlement):
        return
    if not entitlement.allowed:
        raise _inactive_clinic(entitlement, feature="storage")
    subscription = entitlement.subscription
    if subscription is None or subscription.plan.max_storage_mb is None:
        return

    _lock_holder(holder)
    limit_mb = subscription.plan.max_storage_mb
    used = storage_used_bytes(_covered_organizations(holder))
    if used + adding <= limit_mb * MEGABYTE:
        return
    raise PlanRestriction(
        f"O arquivo não cabe no armazenamento do plano {subscription.plan.name} ({limit_mb} MB). "
        "Faça upgrade ou exclua arquivos para continuar.",
        code=PLAN_STORAGE_LIMIT_REACHED,
        feature="storage",
        plan=subscription.plan.name,
        used=used // MEGABYTE,
        limit=limit_mb,
    )
