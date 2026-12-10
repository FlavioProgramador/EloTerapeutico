"""Selectors de submissões de formulários."""

from django.db.models import Q, QuerySet

from apps.forms.models import FormSubmission, TherapeuticForm
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import ALL, OWN, has_capability, scope_for


def _base_queryset():
    return FormSubmission.objects.select_related(
        "organization",
        "form",
        "patient",
        "professional",
        "submitted_by",
        "owner",
    ).prefetch_related("answers", "answers__field")


def submissions_for_form(*, form: TherapeuticForm, user) -> QuerySet[FormSubmission]:
    """Ser dono do formulário não dá acesso às respostas de pacientes de colegas."""

    return submissions_for_user(user=user, organization=form.organization).filter(form=form)


def submissions_for_owner(*, owner, organization=None) -> QuerySet[FormSubmission]:
    queryset = _base_queryset().filter(owner=owner)
    return queryset.filter(organization=organization) if organization else queryset


def submissions_for_user(*, user, organization) -> QuerySet[FormSubmission]:
    membership = OrganizationMembership.objects.filter(
        user=user,
        organization=organization,
        status=OrganizationMembership.Status.ACTIVE,
    ).first()
    queryset = _base_queryset().filter(organization=organization)
    if not has_capability(membership, "forms.view_answers"):
        return queryset.none()
    scope = scope_for(membership, "forms")
    if scope == OWN:
        return queryset.filter(Q(owner=user) | Q(professional=user))
    return queryset if scope == ALL else queryset.none()
