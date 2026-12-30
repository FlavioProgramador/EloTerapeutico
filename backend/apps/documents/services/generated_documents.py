"""Casos de uso de documentos gerados."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from django.db import IntegrityError, models, transaction

from apps.documents.exceptions import DocumentDomainError
from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.documents.selectors import find_by_idempotency_key
from apps.documents.services.access import (
    ensure_document_access,
    ensure_patient_access,
    ensure_template_access,
)
from apps.documents.services.placeholders import (
    build_document_context,
    render_safe_markdown,
    uses_session,
    validate_template_content,
)
from apps.documents.services.sequences import reserve_document_number
from apps.documents.services.signatures import cancel_pending_signature, final_pdf
from apps.patients.models import Patient
from apps.users.services.settings import professional_registration


@dataclass(frozen=True)
class GeneratedDocumentResult:
    document: GeneratedDocument
    created: bool


@dataclass(frozen=True)
class DocumentRemovalResult:
    object_id: int
    archived: bool
    document: GeneratedDocument | None


@dataclass(frozen=True)
class DocumentDownload:
    file: Any
    filename: str
    content_type: str = "application/pdf"


def _ensure_session(*, patient: Patient, template: DocumentTemplate, appointment) -> None:
    """A sessão precisa ser do mesmo paciente e já ter acontecido."""

    if appointment is None:
        if uses_session(template.content, template.header_content, template.footer_content):
            raise DocumentDomainError("Este modelo usa dados da sessão. Emita pela sessão na agenda.")
        return
    if appointment.patient_id != patient.pk or appointment.organization_id != patient.organization_id:
        raise DocumentDomainError("A sessão não é deste paciente.")
    if appointment.status != appointment.Status.COMPLETED:
        raise DocumentDomainError("Marque a sessão como realizada antes de emitir o documento dela.")


@transaction.atomic
def create_generated_document(
    *,
    actor,
    patient: Patient,
    template: DocumentTemplate,
    title: str,
    local_emissao: str = "",
    idempotency_key: str | None = None,
    appointment=None,
) -> GeneratedDocumentResult:
    organization = patient.organization
    ensure_patient_access(actor=actor, patient=patient)
    ensure_template_access(
        actor=actor,
        template=template,
        organization=organization,
    )
    _ensure_session(patient=patient, template=template, appointment=appointment)

    normalized_key = (idempotency_key or "").strip() or None
    if normalized_key and len(normalized_key) > 128:
        raise DocumentDomainError(
            "A chave de idempotência deve possuir no máximo 128 caracteres."
        )
    if normalized_key:
        existing = find_by_idempotency_key(
            organization=organization,
            idempotency_key=normalized_key,
        )
        if existing:
            ensure_document_access(actor=actor, document=existing)
            return GeneratedDocumentResult(document=existing, created=False)

    number = reserve_document_number(organization=organization, owner=actor)
    context = build_document_context(
        patient=patient,
        professional=actor,
        document_number=number,
        local_emissao=local_emissao,
        appointment=appointment,
    )
    validate_template_content(template.content)
    rendered = render_safe_markdown(template.content, context)

    try:
        document = GeneratedDocument.objects.create(
            organization=organization,
            owner=actor,
            professional=actor,
            patient=patient,
            appointment=appointment,
            template=template,
            title=title.strip() or template.name,
            document_type=template.document_type,
            category=template.category,
            document_number=number,
            template_name_snapshot=template.name,
            template_version_snapshot=template.version,
            template_content_snapshot=template.content,
            template_header_snapshot=template.header_content,
            template_footer_snapshot=template.footer_content,
            include_professional_identification_snapshot=template.include_professional_identification,
            include_clinic_identification_snapshot=template.include_clinic_identification,
            requires_signature_snapshot=template.requires_signature,
            rendered_content=rendered,
            context_snapshot=json.dumps(context, ensure_ascii=False),
            professional_name_snapshot=actor.full_name,
            professional_registration_snapshot=professional_registration(actor),
            idempotency_key=normalized_key,
        )
    except IntegrityError:
        if normalized_key:
            existing = find_by_idempotency_key(
                organization=organization,
                idempotency_key=normalized_key,
            )
            if existing:
                ensure_document_access(actor=actor, document=existing)
                return GeneratedDocumentResult(document=existing, created=False)
        raise

    DocumentTemplate.objects.filter(pk=template.pk).update(
        usage_count=models.F("usage_count") + 1
    )
    return GeneratedDocumentResult(document=document, created=True)


@transaction.atomic
def update_document_draft(
    *,
    document: GeneratedDocument,
    validated_data: dict,
    actor=None,
) -> GeneratedDocument:
    if actor is not None:
        ensure_document_access(actor=actor, document=document)
    if document.status != GeneratedDocument.Status.DRAFT:
        raise DocumentDomainError("Somente documentos em rascunho podem ser editados.")
    for field, value in validated_data.items():
        setattr(document, field, value)
    context = json.loads(document.context_snapshot or "{}")
    document.rendered_content = render_safe_markdown(
        document.template_content_snapshot,
        context,
    )
    document.full_clean()
    document.save()
    return document


@transaction.atomic
def archive_document(*, document: GeneratedDocument, actor=None) -> GeneratedDocument:
    if actor is not None:
        ensure_document_access(actor=actor, document=document)
    cancel_pending_signature(document)
    document.archive()
    return document


@transaction.atomic
def remove_or_archive_document(
    *,
    actor,
    document: GeneratedDocument,
) -> DocumentRemovalResult:
    ensure_document_access(actor=actor, document=document)
    object_id = document.pk
    if document.status == GeneratedDocument.Status.DRAFT and not document.pdf_file:
        document.delete()
        return DocumentRemovalResult(
            object_id=object_id,
            archived=False,
            document=None,
        )
    archived = archive_document(actor=actor, document=document)
    return DocumentRemovalResult(
        object_id=object_id,
        archived=True,
        document=archived,
    )


@transaction.atomic
def cancel_document(*, document: GeneratedDocument, actor=None) -> GeneratedDocument:
    if actor is not None:
        ensure_document_access(actor=actor, document=document)
    if document.status not in (
        GeneratedDocument.Status.DRAFT,
        GeneratedDocument.Status.FAILED,
    ):
        raise DocumentDomainError(
            "Somente rascunhos ou documentos com falha podem ser cancelados."
        )
    document.status = GeneratedDocument.Status.CANCELLED
    document.save(update_fields=["status", "updated_at"])
    return document


def prepare_document_download(
    *,
    actor,
    document: GeneratedDocument,
) -> DocumentDownload:
    ensure_document_access(actor=actor, document=document)
    if document.status != GeneratedDocument.Status.COMPLETED or not document.pdf_file:
        raise DocumentDomainError("O arquivo ainda não está disponível.")
    final = final_pdf(document)
    final.open("rb")
    return DocumentDownload(
        file=final,
        filename=f"{document.document_number}.pdf",
    )
