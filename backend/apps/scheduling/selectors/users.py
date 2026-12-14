"""Selectors de usuários relevantes para scheduling."""

from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited, practicing_q


def clinic_professionals(organization):
    """Quem atende nesta clínica hoje."""

    return get_user_model().objects.filter(
        is_active=True,
        pk__in=OrganizationMembership.objects.filter(
            practicing_q(),
            organization=organization,
            status=OrganizationMembership.Status.ACTIVE,
        ).values("user_id"),
    )


def get_accessible_therapist(*, actor, organization, membership, therapist_id=None):
    """Profissional da agenda consultada: o escolhido na clínica ou a própria pessoa.

    Quem alcança só a própria agenda recebe sempre a si mesmo. Para os demais, o
    profissional precisa atender na clínica ativa; de outra clínica, 404.
    """

    if not therapist_id or is_limited(membership, "scheduling"):
        return actor
    return get_object_or_404(clinic_professionals(organization), pk=therapist_id)


__all__ = ["clinic_professionals", "get_accessible_therapist"]
