"""Selectors de submissões de formulários."""

from django.db.models import Count, Exists, OuterRef, Q, QuerySet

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


def submission_counts(*, user, organization, form_ids) -> dict[int, dict[str, int]]:
    """Quantos esperam resposta e quantos foram respondidos, por formulário, do que a pessoa pode ver."""

    from apps.communications.models import PublicCommunicationActionToken

    sent = PublicCommunicationActionToken.objects.filter(
        form_submission=OuterRef("pk"), purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS
    )
    status = FormSubmission.Status
    rows = (
        submissions_for_user(user=user, organization=organization)
        .prefetch_related(None)
        .select_related(None)
        .filter(form_id__in=form_ids)
        .annotate(was_sent=Exists(sent))
        .order_by()
        .values("form_id")
        .annotate(
            waiting=Count("pk", filter=Q(status=status.DRAFT, was_sent=True)),
            answered=Count("pk", filter=Q(status__in=[status.SUBMITTED, status.REVIEWED])),
        )
    )
    return {row["form_id"]: {"waiting": row["waiting"], "answered": row["answered"]} for row in rows}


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
