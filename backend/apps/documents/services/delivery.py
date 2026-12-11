"""Entrega do documento emitido ao paciente: e-mail com link pessoal ou link para copiar."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from apps.documents.exceptions import DocumentDomainError
from apps.documents.models import GeneratedDocument

from .access import ensure_document_access

LINK_HOURS = 72


def _ensure_deliverable(*, actor, document: GeneratedDocument) -> None:
    ensure_document_access(actor=actor, document=document)
    if document.status != GeneratedDocument.Status.COMPLETED or not document.pdf_file:
        raise DocumentDomainError("Gere o PDF antes de enviar o documento ao paciente.")
    if document.patient_id is None:
        raise DocumentDomainError("Este documento não tem paciente vinculado.")


def issue_document_link(*, actor, document: GeneratedDocument) -> str:
    """Link pessoal do paciente para baixar o PDF (vale 72 horas, até 10 downloads)."""

    from apps.communications.services import issue_document_access_link

    _ensure_deliverable(actor=actor, document=document)
    return issue_document_access_link(document.owner, document.patient, document)


def send_document_by_email(*, actor, document: GeneratedDocument):
    """Envia ao paciente, por e-mail, o link pessoal do documento."""

    from apps.communications.models import Communication
    from apps.communications.services import create_communication, issue_document_access_link
    from apps.patients.services.registration import clinic_display_name, patient_first_name

    _ensure_deliverable(actor=actor, document=document)
    patient = document.patient
    if not patient.email:
        raise DocumentDomainError("O paciente não tem e-mail cadastrado. Copie o link e envie por outro canal.")
    # Um e-mail por documento e por minuto: cliques repetidos não viram mensagens repetidas.
    key = f"generated-document:{document.pk}:email:{timezone.now():%Y%m%d%H%M}"
    with transaction.atomic():
        existing = Communication.objects.filter(
            organization=document.organization, idempotency_key=key
        ).first()
        if existing is not None:
            return existing
        url = issue_document_access_link(document.owner, patient, document)
        body = (
            f"Olá, {patient_first_name(patient)}!\n\n"
            f"{clinic_display_name(document.organization)} enviou o documento “{document.title}” para você. "
            f"Baixe com segurança neste link pessoal:\n\n{url}\n\n"
            f"O link vale por {LINK_HOURS} horas. "
            "Se você não reconhece este envio, ignore esta mensagem."
        )
        return create_communication(
            owner=document.owner,
            created_by=actor,
            organization=document.organization,
            patient=patient,
            document=document,
            channel=Communication.Channel.EMAIL,
            category=Communication.Category.DOCUMENT_AVAILABLE,
            subject="Documento disponível para você",
            body=body,
            idempotency_key=key,
            source_event="document.sent",
            source_object_type="documents.GeneratedDocument",
            source_object_id=str(document.pk),
        )


BATCH_LIMIT = 50


def send_documents_by_email(*, actor, documents) -> dict[str, list]:
    """Envia cada documento ao seu paciente; um que não dá certo não impede os outros.

    Devolve ``sent`` (os documentos enviados) e ``skipped`` (documento e motivo, como
    paciente sem e-mail ou PDF ainda não gerado).
    """

    from django.core.exceptions import PermissionDenied, ValidationError

    from apps.core.public_errors import public_message

    sent: list[GeneratedDocument] = []
    skipped: list[tuple[GeneratedDocument, str]] = []
    for document in documents:
        try:
            send_document_by_email(actor=actor, document=document)
        except DocumentDomainError as exc:
            skipped.append((document, str(exc)))
        except (PermissionDenied, ValidationError) as exc:
            # Inclui o paciente que pediu para não receber e-mail.
            skipped.append((document, public_message(exc)))
        else:
            sent.append(document)
    return {"sent": sent, "skipped": skipped}
