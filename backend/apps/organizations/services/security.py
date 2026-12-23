"""Exigência de verificação em duas etapas para quem acessa prontuário na clínica."""

from __future__ import annotations

from django.db import transaction

from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event
from apps.organizations.exceptions import OwnMFARequiredError
from apps.organizations.models import OrganizationMembership, OrganizationSettings
from apps.organizations.permissions import mfa_pending_members_q
from apps.users.services import mfa


def security_state(*, actor, organization) -> dict[str, object]:
    settings = OrganizationSettings.objects.filter(organization=organization).first()
    return {
        "require_mfa": bool(settings and settings.require_mfa),
        "own_mfa_enabled": mfa.is_enabled(actor),
        "members_without_mfa": OrganizationMembership.objects.filter(
            mfa_pending_members_q(),
            organization=organization,
            status=OrganizationMembership.Status.ACTIVE,
        ).count(),
    }


@transaction.atomic
def set_mfa_requirement(*, actor, organization, required: bool, request=None) -> None:
    """Liga ou desliga a exigência. Só liga quem já ativou a própria verificação."""

    if required and not mfa.is_enabled(actor):
        raise OwnMFARequiredError()
    OrganizationSettings.objects.get_or_create(
        organization=organization, defaults={"default_timezone": organization.timezone}
    )
    settings = OrganizationSettings.objects.select_for_update().get(organization=organization)
    if settings.require_mfa == required:
        return
    settings.require_mfa = required
    settings.save(update_fields=["require_mfa", "updated_at"])
    # A clínica vai explícita: a do pedido pode ser outra, quando a pessoa tem mais de uma.
    record_audit_event(
        action=AuditLog.Action.UPDATE,
        actor=actor,
        organization=organization,
        resource_repr=f"Exigência de verificação em duas etapas {'ligada' if required else 'desligada'}",
        request=request,
        source="organizations.security",
    )
