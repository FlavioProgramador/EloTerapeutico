"""Respostas de um formulário: novas, revisadas e aguardando, para o painel da lista.

Só entram envios a pacientes cujo prontuário a pessoa pode abrir: é a mesma
regra de quem lê as respostas dentro do prontuário.
"""

from __future__ import annotations

from typing import Any, Literal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Exists, Max, OuterRef, Q, QuerySet, Subquery
from django.utils import timezone

from apps.forms.models import FormSubmission, TherapeuticForm
from apps.forms.selectors import submissions_for_user

Tab = Literal["new", "reviewed", "waiting"]
TABS: tuple[Tab, ...] = ("new", "reviewed", "waiting")
STATUS = FormSubmission.Status


def _sent_token():
    from apps.communications.models import PublicCommunicationActionToken

    return PublicCommunicationActionToken.objects.filter(
        form_submission=OuterRef("pk"), purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS
    )


def visible_submissions(*, user, organization) -> QuerySet[FormSubmission]:
    """Envios a pacientes que a pessoa atende, com a marca de que o link saiu."""

    from apps.patients.models import Patient
    from apps.patients.services.access_control import clinical_record_access_q

    patients = Patient.objects.filter(clinical_record_access_q(user), organization=organization).values("pk")
    return (
        submissions_for_user(user=user, organization=organization)
        .filter(patient__in=patients)
        .annotate(was_sent=Exists(_sent_token()))
    )


def tab_filter(tab: Tab) -> Q:
    if tab == "new":
        return Q(status=STATUS.SUBMITTED)
    if tab == "reviewed":
        return Q(status=STATUS.REVIEWED)
    return Q(status=STATUS.DRAFT, was_sent=True)


def response_counts(*, user, organization, form_ids) -> dict[int, dict[str, int]]:
    """Por formulário: aguardando, respondidos (novos + revisados) e novos."""

    rows = (
        visible_submissions(user=user, organization=organization)
        .prefetch_related(None)
        .select_related(None)
        .filter(form_id__in=form_ids)
        .order_by()
        .values("form_id")
        .annotate(
            waiting=Count("pk", filter=tab_filter("waiting")),
            new=Count("pk", filter=tab_filter("new")),
            reviewed=Count("pk", filter=tab_filter("reviewed")),
        )
    )
    return {
        row["form_id"]: {
            "waiting": row["waiting"],
            "new": row["new"],
            "answered": row["new"] + row["reviewed"],
            "reviewed": row["reviewed"],
        }
        for row in rows
    }


def _with_link_expiry(queryset: QuerySet[FormSubmission]) -> QuerySet[FormSubmission]:
    """Quando vence o link ainda válido mais recente (vazio se não há link valendo)."""

    link_expiry = (
        _sent_token()
        .filter(used_at__isnull=True, revoked_at__isnull=True)
        .order_by()
        .values("form_submission")
        .annotate(last=Max("expires_at"))
        .values("last")
    )
    return queryset.annotate(link_expires_at=Subquery(link_expiry[:1]))


def form_responses(*, user, organization, form: TherapeuticForm, tab: Tab) -> QuerySet[FormSubmission]:
    """Uma aba do painel. Novas e revisadas pela data da resposta; aguardando pela do envio."""

    queryset = _with_link_expiry(
        visible_submissions(user=user, organization=organization)
        .prefetch_related(None)
        .select_related(None)
        .select_related("patient", "reviewed_by", "form")
        .filter(form=form)
        .filter(tab_filter(tab))
    )
    if tab == "waiting":
        return queryset.order_by("-created_at", "-pk")
    return queryset.order_by("-submitted_at", "-pk")


def waiting_submissions(*, user, organization) -> QuerySet[FormSubmission]:
    """Tudo o que foi enviado e ainda não voltou, de todos os formulários, do envio mais antigo."""

    return _with_link_expiry(
        visible_submissions(user=user, organization=organization)
        .prefetch_related(None)
        .select_related(None)
        .select_related("patient", "form")
        .filter(tab_filter("waiting"))
    ).order_by("created_at", "pk")


def response_row(submission: FormSubmission) -> dict[str, Any]:
    patient = submission.patient
    return {
        "id": submission.pk,
        "patient": {"id": patient.pk, "name": patient.display_name} if patient else None,
        "status": submission.status,
        "sent_at": submission.created_at,
        "submitted_at": submission.submitted_at,
        "reviewed_at": submission.reviewed_at,
        "reviewed_by": _person(submission.reviewed_by),
        "score": submission.score,
        "score_band": submission.score_band,
        "attention": list(submission.score_flags or []),
        "link_expires_at": getattr(submission, "link_expires_at", None),
    }


def _person(user) -> str | None:
    if user is None:
        return None
    return user.full_name or "Alguém da equipe"


@transaction.atomic
def set_reviewed(*, actor, submission: FormSubmission, reviewed: bool) -> FormSubmission:
    """Marca (ou desmarca) uma resposta como lida. Só vale para o que foi respondido."""

    submission = FormSubmission.objects.select_for_update(of=("self",)).get(pk=submission.pk)
    if submission.status not in (STATUS.SUBMITTED, STATUS.REVIEWED):
        raise ValidationError("Só dá para revisar um formulário já respondido.")
    changes = (
        {"status": STATUS.REVIEWED, "reviewed_by": actor, "reviewed_at": timezone.now()}
        if reviewed
        else {"status": STATUS.SUBMITTED, "reviewed_by": None, "reviewed_at": None}
    )
    # update() e não save(): voltar para "respondido" pelo save dispararia de novo o
    # evento form.submitted, e uma automação poderia escrever ao paciente.
    FormSubmission.objects.filter(pk=submission.pk).update(**changes, updated_at=timezone.now())
    submission.refresh_from_db()
    return submission
