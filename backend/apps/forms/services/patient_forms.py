"""Envio de formulários ao paciente por link individual.

O link usa o mesmo token público das Comunicações: vale sete dias, só o hash
fica no banco e deixa de funcionar quando o formulário é respondido.
"""

from __future__ import annotations

from typing import Any

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import QuerySet
from django.utils import timezone

from apps.forms.models import FormSubmission, FormTemplate, TherapeuticForm
from apps.forms.models.choices import FormCategory
from apps.forms.selectors import active_form_templates, forms_for_user
from apps.forms.services.scales import SCALES, _scale_form
from apps.forms.services.therapeutic_forms import create_form


def sendable_forms(*, user, organization) -> QuerySet[TherapeuticForm]:
    return forms_for_user(user=user, organization=organization).filter(status=TherapeuticForm.Status.ACTIVE)


def sendable_templates(*, user, organization) -> QuerySet[FormTemplate]:
    """Modelos prontos que ainda não viraram um formulário de quem envia."""

    used = sendable_forms(user=user, organization=organization).exclude(source_template=None)
    # Modelos de evolução são escritos pelo profissional, não pelo paciente.
    return (
        active_form_templates(organization=organization)
        .exclude(category=FormCategory.EVOLUTION)
        .exclude(pk__in=used.order_by().values("source_template_id"))
    )


def patient_submissions(patient) -> QuerySet[FormSubmission]:
    """Formulários enviados ao paciente ou já respondidos; rascunhos internos ficam de fora."""

    from apps.communications.models import PublicCommunicationActionToken

    sent = PublicCommunicationActionToken.objects.filter(
        patient=patient, purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS
    ).values("form_submission_id")
    submissions = FormSubmission.objects.filter(organization=patient.organization, patient=patient)
    drafts = submissions.filter(status=FormSubmission.Status.DRAFT, pk__in=sent)
    answered = submissions.filter(status__in=[FormSubmission.Status.SUBMITTED, FormSubmission.Status.REVIEWED])
    return (drafts | answered).select_related("form", "reviewed_by").order_by("-created_at", "-pk")


def form_from_template(*, actor, organization, template: FormTemplate) -> TherapeuticForm:
    if template.scale_key in SCALES:
        return _scale_form(organization=organization, actor=actor, scale=SCALES[template.scale_key])
    return create_form(
        actor=actor,
        organization=organization,
        validated_data={
            "name": template.name,
            "description": template.description,
            "category": template.category,
            "source_template": template,
            "fields": template.fields_schema,
        },
    )


@transaction.atomic
def send_form(*, actor, patient, form: TherapeuticForm) -> tuple[FormSubmission, bool]:
    """Devolve o envio e se ele é novo. Um envio pendente do mesmo formulário é reaproveitado."""

    if not form.fields.filter(is_visible=True, removed_at__isnull=True).exclude(type="heading").exists():
        raise ValidationError("Este formulário ainda não tem perguntas.")
    # Trava o paciente: dois cliques seguidos não criam dois envios.
    type(patient).all_objects.select_for_update().filter(pk=patient.pk).exists()
    pending = patient_submissions(patient).filter(form=form, status=FormSubmission.Status.DRAFT).first()
    if pending is not None:
        return pending, False
    submission = FormSubmission(
        organization=patient.organization,
        form=form,
        owner=patient.therapist,
        professional=actor,
        patient=patient,
    )
    submission.full_clean()
    submission.save()
    return submission, True


def issue_link(submission: FormSubmission) -> str:
    """Link novo, relativo ao site. Os anteriores continuam valendo até a resposta."""

    from apps.communications.services import issue_form_access_link

    if submission.status != FormSubmission.Status.DRAFT:
        raise ValidationError("Este formulário já foi respondido ou cancelado.")
    url = issue_form_access_link(submission.owner, submission.patient, submission)
    return url[url.index("/comunicacoes/acao/") :]


def has_automatic_delivery(submission: FormSubmission) -> bool:
    """A clínica já envia o formulário sozinha por uma automação?"""

    from apps.communications.signals.common import has_active_automation

    return has_active_automation(submission.owner, "form.assigned", submission.organization)


def send_by_email(*, actor, submission: FormSubmission):
    from apps.communications.models import Communication
    from apps.communications.services import create_communication, issue_form_access_link
    from apps.patients.services.registration import clinic_display_name, patient_first_name

    patient = submission.patient
    if submission.status != FormSubmission.Status.DRAFT:
        raise ValidationError("Este formulário já foi respondido ou cancelado.")
    if patient is None or not patient.email:
        raise ValidationError("O paciente não tem e-mail cadastrado.")
    # Um e-mail por formulário e por minuto: cliques repetidos não viram mensagens repetidas.
    key = f"form-submission:{submission.pk}:email:{timezone.now():%Y%m%d%H%M}"
    with transaction.atomic():
        existing = Communication.objects.filter(
            organization=submission.organization, idempotency_key=key
        ).first()
        if existing is not None:
            return existing
        url = issue_form_access_link(submission.owner, patient, submission)
        body = (
            f"Olá, {patient_first_name(patient)}!\n\n"
            f"{clinic_display_name(patient.organization)} pediu que você responda ao formulário "
            f"“{submission.form.name}”. Responda com segurança neste link pessoal:\n\n{url}\n\n"
            "O link vale por 7 dias. Se você não reconhece este pedido, ignore esta mensagem."
        )
        return create_communication(
            owner=submission.owner,
            created_by=actor,
            organization=submission.organization,
            patient=patient,
            form_submission=submission,
            channel=Communication.Channel.EMAIL,
            category=Communication.Category.FORM_REQUEST,
            subject="Formulário para você responder",
            body=body,
            idempotency_key=key,
            source_event="form.sent",
            source_object_type="forms.FormSubmission",
            source_object_id=str(submission.pk),
        )


@transaction.atomic
def cancel_submission(submission: FormSubmission) -> FormSubmission:
    """Cancela um envio sem resposta: os links param e as mensagens pendentes não saem."""

    from apps.communications.models import PublicCommunicationActionToken
    from apps.communications.services import cancel_pending_for_source

    submission = FormSubmission.objects.select_for_update(of=("self",)).select_related("owner", "organization").get(
        pk=submission.pk
    )
    if submission.status != FormSubmission.Status.DRAFT:
        raise ValidationError("Só dá para cancelar um formulário ainda não respondido.")
    submission.status = FormSubmission.Status.ARCHIVED
    submission.save(update_fields=["status", "updated_at"])
    PublicCommunicationActionToken.objects.filter(
        form_submission=submission, used_at__isnull=True, revoked_at__isnull=True
    ).update(revoked_at=timezone.now())
    cancel_pending_for_source(
        owner=submission.owner,
        organization=submission.organization,
        source_event_prefix="form.",
        source_object_type="forms.FormSubmission",
        source_object_id=str(submission.pk),
    )
    return submission


def submission_summary(submission: FormSubmission) -> dict[str, Any]:
    return {
        "id": submission.pk,
        "form_name": submission.form.name,
        "status": submission.status,
        "sent_at": submission.created_at,
        "submitted_at": submission.submitted_at,
        "score": submission.score,
        "score_band": submission.score_band,
        "reviewed_at": submission.reviewed_at,
        "attention": list(submission.score_flags or []),
    }


def submission_answers(submission: FormSubmission) -> list[dict[str, Any]]:
    """Todas as perguntas visíveis, inclusive as que ficaram sem resposta."""

    values = {answer.field_id: answer.value for answer in submission.answers.all()}
    return [
        {"id": field.pk, "type": field.type, "label": field.label, "value": values.get(field.pk)}
        for field in submission.form.fields.order_by("order", "id")
        if field.pk in values or (field.is_visible and field.removed_at is None)
    ]
