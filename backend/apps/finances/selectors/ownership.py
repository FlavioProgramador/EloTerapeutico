"""Responsável pelos lançamentos que são da clínica, não de um profissional."""

from __future__ import annotations

from apps.organizations.models import Organization, OrganizationMembership
from apps.organizations.permissions import owner_q
from apps.users.models import User


def clinic_owner(organization: Organization) -> User | None:
    membership = (
        OrganizationMembership.objects.filter(
            owner_q(),
            organization=organization,
            status=OrganizationMembership.Status.ACTIVE,
        )
        .select_related("user")
        .order_by("created_at")
        .first()
    )
    return membership.user if membership is not None else None
