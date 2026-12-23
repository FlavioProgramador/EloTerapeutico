"""Casos de uso de formulários terapêuticos."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from apps.forms.models import FormAnswer, FormField, TherapeuticForm
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import has_capability, is_limited


def _membership(*, actor, organization=None):
    memberships = OrganizationMembership.objects.filter(
        user=actor,
        status=OrganizationMembership.Status.ACTIVE,
    ).select_related("organization")
    if organization is not None:
        membership = memberships.filter(organization=organization).first()
    else:
        membership = memberships.filter(is_default=True).first()
        if membership is None:
            first_two = list(memberships[:2])
            membership = first_two[0] if len(first_two) == 1 else None
    if membership is None or not has_capability(membership, "forms.manage"):
        raise PermissionDenied("Você não pode gerenciar formulários nesta organização.")
    return membership


def _ensure_form_access(*, actor, form, organization=None):
    membership = _membership(
        actor=actor,
        organization=organization or form.organization,
    )
    if form.organization_id != membership.organization_id:
        raise PermissionDenied("O formulário pertence a outra organização.")
    if (
        is_limited(membership, "forms")
        and form.owner_id != actor.pk
    ):
        raise PermissionDenied("O formulário pertence a outro profissional.")
    return membership


def _field_values(field: dict, index: int) -> dict:
    return {
        "type": field["type"],
        "label": field["label"],
        "placeholder": field.get("placeholder", ""),
        "help_text": field.get("help_text", ""),
        "required": field.get("required", False),
        "order": field.get("order") or index,
        "is_visible": field.get("is_visible", True),
        "internal_id": field.get("internal_id", ""),
        "config": field.get("config") or {},
    }


# Mudar isto muda o que foi perguntado: a resposta antiga deixaria de fazer sentido.
QUESTION_ATTRIBUTES = ("type", "label")
QUESTION_CONFIG = ("options", "min", "max", "step", "min_label", "max_label", "allow_other")


def _same_question(field: FormField, values: dict) -> bool:
    return all(getattr(field, name) == values[name] for name in QUESTION_ATTRIBUTES) and all(
        (field.config or {}).get(name) == values["config"].get(name) for name in QUESTION_CONFIG
    )


def replace_form_fields(*, form: TherapeuticForm, fields: list[dict]) -> None:
    """Deixa o formulário com estas perguntas, sem perder respostas.

    Pergunta reconhecida pelo ``id`` é mantida, e o link que o paciente já abriu
    continua valendo. Se ela tem resposta e a pergunta em si mudou, ou se saiu do
    formulário, a antiga é retirada (``removed_at``) e as respostas ficam com ela.
    """

    current = {field.pk: field for field in form.fields.filter(removed_at__isnull=True)}
    answered = set(FormAnswer.objects.filter(field__form=form).values_list("field_id", flat=True))
    kept: set[int] = set()
    for index, item in enumerate(fields, start=1):
        values = _field_values(item, index)
        field = current.get(item.get("id") or 0)
        if field is None or field.pk in kept or (field.pk in answered and not _same_question(field, values)):
            FormField.objects.create(form=form, **values)
            continue
        kept.add(field.pk)
        for name, value in values.items():
            setattr(field, name, value)
        field.save()
    gone = set(current) - kept
    form.fields.filter(pk__in=gone & answered).update(removed_at=timezone.now())
    form.fields.filter(pk__in=gone - answered).delete()
    # O prefetch feito antes da edição mostraria as perguntas antigas.
    getattr(form, "_prefetched_objects_cache", {}).pop("fields", None)


@transaction.atomic
def create_form(*, actor, validated_data: dict, organization=None) -> TherapeuticForm:
    membership = _membership(actor=actor, organization=organization)
    fields = validated_data.pop("fields", [])
    form = TherapeuticForm(
        organization=membership.organization,
        owner=actor,
        created_by=actor,
        updated_by=actor,
        **validated_data,
    )
    form.full_clean()
    form.save()
    replace_form_fields(form=form, fields=fields)
    return form


@transaction.atomic
def update_form(
    *,
    actor,
    form: TherapeuticForm,
    validated_data: dict,
    organization=None,
) -> TherapeuticForm:
    form = TherapeuticForm.objects.select_for_update(of=("self",)).select_related(
        "organization",
        "owner",
        "source_template",
    ).get(pk=form.pk)
    _ensure_form_access(actor=actor, form=form, organization=organization)
    fields = validated_data.pop("fields", None)
    for attr, value in validated_data.items():
        setattr(form, attr, value)
    form.updated_by = actor
    form.full_clean()
    form.save()
    if fields is not None:
        replace_form_fields(form=form, fields=fields)
    return form


@transaction.atomic
def duplicate_form(
    *,
    actor,
    source: TherapeuticForm,
    organization=None,
) -> TherapeuticForm:
    membership = _ensure_form_access(
        actor=actor,
        form=source,
        organization=organization,
    )
    copy = TherapeuticForm.objects.create(
        organization=membership.organization,
        owner=actor,
        name=f"{source.name} (cópia)",
        description=source.description,
        category=source.category,
        source_template=source.source_template,
        created_by=actor,
        updated_by=actor,
    )
    replace_form_fields(
        form=copy,
        fields=[
            {
                "type": field.type,
                "label": field.label,
                "placeholder": field.placeholder,
                "help_text": field.help_text,
                "required": field.required,
                "order": field.order,
                "is_visible": field.is_visible,
                "internal_id": field.internal_id,
                "config": field.config,
            }
            for field in source.current_fields
        ],
    )
    return copy


@transaction.atomic
def archive_form(*, actor, form: TherapeuticForm, organization=None) -> TherapeuticForm:
    form = TherapeuticForm.objects.select_for_update().get(pk=form.pk)
    _ensure_form_access(actor=actor, form=form, organization=organization)
    form.archive(actor)
    return form


@transaction.atomic
def restore_form(*, actor, form: TherapeuticForm, organization=None) -> TherapeuticForm:
    form = TherapeuticForm.objects.select_for_update().get(pk=form.pk)
    _ensure_form_access(actor=actor, form=form, organization=organization)
    form.restore(actor)
    return form


@transaction.atomic
def delete_or_archive_form(
    *,
    actor,
    form: TherapeuticForm,
    organization=None,
) -> tuple[TherapeuticForm | None, bool]:
    form = TherapeuticForm.objects.select_for_update().get(pk=form.pk)
    _ensure_form_access(actor=actor, form=form, organization=organization)
    if form.submissions.exists():
        form.archive(actor)
        return form, False
    form.delete()
    return None, True
