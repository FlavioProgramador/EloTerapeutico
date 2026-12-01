"""Regras centralizadas de acesso a pacientes dentro do tenant ativo."""

from django.db.models import Q

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import ALL, OWN, capability_q, has_capability, scope_for, scope_q


def _resolve_membership(user, *, organization_id, membership=None):
    """Resolve a membership quando adapters legados ainda não passam o contexto."""

    if membership is not None:
        return membership
    if not user or not getattr(user, "is_authenticated", False):
        return None
    return (
        OrganizationMembership.objects.filter(
            user=user,
            organization_id=organization_id,
            status=OrganizationMembership.Status.ACTIVE,
        )
        .select_related("organization")
        .first()
    )


def patient_access_q(user, *, membership=None) -> Q:
    """Restringe pacientes por memberships ativas e vínculos clínicos."""

    if not user or not getattr(user, "is_authenticated", False):
        return Q(pk__in=[])

    if membership is not None:
        if (
            membership.user_id != user.pk
            or membership.status != OrganizationMembership.Status.ACTIVE
        ):
            return Q(pk__in=[])
        scope = scope_for(membership, "patients")
        if scope == ALL:
            return Q(organization_id=membership.organization_id)
        if scope == OWN:
            return Q(organization_id=membership.organization_id) & (
                Q(therapist=user)
                | Q(
                    professional_links__professional=user,
                    professional_links__is_active=True,
                )
            )
        return Q(pk__in=[])

    active_memberships = OrganizationMembership.objects.filter(
        user=user,
        status=OrganizationMembership.Status.ACTIVE,
    )
    full_scope_orgs = active_memberships.filter(
        scope_q("patients", ALL),
    ).values_list("organization_id", flat=True)
    therapist_orgs = active_memberships.filter(
        scope_q("patients", OWN),
    ).values_list("organization_id", flat=True)

    return Q(organization_id__in=full_scope_orgs) | (
        Q(organization_id__in=therapist_orgs)
        & (
            Q(therapist=user)
            | Q(
                professional_links__professional=user,
                professional_links__is_active=True,
            )
        )
    )


def can_access_patient(
    user,
    patient,
    *,
    membership=None,
    allow_secretary: bool = False,
) -> bool:
    """Valida tenant, membership ativa e vínculo mínimo necessário."""

    membership = _resolve_membership(
        user,
        organization_id=patient.organization_id,
        membership=membership,
    )
    if membership is None:
        return False
    if membership.user_id != user.pk or membership.organization_id != patient.organization_id:
        return False
    if membership.status != OrganizationMembership.Status.ACTIVE:
        return False
    scope = scope_for(membership, "patients" if allow_secretary else "patients.care")
    if scope == ALL:
        return True
    if scope == OWN:
        if patient.therapist_id == user.id:
            return True
        return patient.professional_links.filter(
            professional_id=user.id,
            is_active=True,
        ).exists()
    return False


def clinical_record_access_q(user, *, capability: str = "records.view") -> Q:
    """Como ``patient_access_q``, limitado a tenants onde o papel tem a capability clínica."""

    if not user or not getattr(user, "is_authenticated", False):
        return Q(pk__in=[])
    clinical_orgs = OrganizationMembership.objects.filter(
        capability_q(capability),
        user=user,
        status=OrganizationMembership.Status.ACTIVE,
    ).values_list("organization_id", flat=True)
    return patient_access_q(user) & Q(organization_id__in=clinical_orgs)


def can_access_clinical_record(
    user,
    patient,
    *,
    membership=None,
    capability: str = "records.view",
) -> bool:
    """Autoriza o prontuário: vínculo com o paciente e capability clínica.

    Papéis administrativos (financeiro, recepção, somente leitura) enxergam o
    cadastro do paciente, mas não anamnese, evoluções, metas ou anexos clínicos.
    """

    membership = _resolve_membership(
        user,
        organization_id=patient.organization_id,
        membership=membership,
    )
    if not has_capability(membership, capability):
        return False
    return can_access_patient(
        user,
        patient,
        membership=membership,
        allow_secretary=False,
    )


def can_manage_patient(user, patient, *, membership=None) -> bool:
    """Autoriza alteração apenas no mesmo tenant e para papéis com escrita."""

    membership = _resolve_membership(
        user,
        organization_id=patient.organization_id,
        membership=membership,
    )
    if membership is None or not can_access_patient(
        user,
        patient,
        membership=membership,
        allow_secretary=True,
    ):
        return False
    scope = scope_for(membership, "patients.manage")
    return scope == ALL or (scope == OWN and patient.therapist_id == user.id)
