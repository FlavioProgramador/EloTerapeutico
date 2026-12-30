"""Assinatura eletrônica pelo link pessoal, confirmada por código enviado ao e-mail.

- O PDF original não muda: a versão final junta o original e uma página de comprovante.
- O código sai por e-mail do sistema, fora do histórico de Comunicações, que a equipe lê.
- O valor probatório é o de uma assinatura eletrônica simples, sem certificado ICP-Brasil.
"""

from __future__ import annotations

import html
import logging
import re
import secrets
from datetime import timedelta
from io import BytesIO
from typing import Any

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from apps.audit.models import AuditLog
from apps.audit.services import extract_request_context, record_audit_event
from apps.core.validators.identifiers import validate_cpf
from apps.documents.exceptions import DocumentDomainError
from apps.documents.infrastructure.pdf.renderer import HTML, render_html_to_pdf
from apps.documents.models import DocumentSignatureRequest, GeneratedDocument

from .access import ensure_document_access
from .signature_block import SIGNATURE_CSS, local_time, signature_block
from .signature_ink import ink_from_name, ink_from_strokes

logger = logging.getLogger(__name__)

REQUEST_DAYS = 15
CODE_MINUTES = 10
MAX_ATTEMPTS = 5
MAX_CODES = 8
RESEND_SECONDS = 60
AUDIT_SOURCE = "documents.signature"
CONSENT_VERSION = "assinatura-2026-12"
CONSENT_TEXT = (
    "Li o documento e concordo com ele. Aceito assinar por meio eletrônico, confirmando com o "
    "código enviado ao meu e-mail."
)

Status = DocumentSignatureRequest.Status
Role = DocumentSignatureRequest.SignerRole
Method = DocumentSignatureRequest.Method


class SignatureError(ValidationError):
    """Mensagem escrita para quem assina; ``field`` diz qual campo corrigir."""

    def __init__(self, message: str, field: str = ""):
        super().__init__(message)
        self.field = field


# --- Pedido, do lado da clínica ------------------------------------------------------


def _signer(patient, role: str | None) -> tuple[str, str, str]:
    if patient.is_minor:
        if role == Role.PATIENT:
            raise DocumentDomainError("Paciente menor de idade: quem assina é o responsável legal.")
        role = Role.GUARDIAN
    role = role or Role.PATIENT
    if role == Role.GUARDIAN:
        name, email, who = patient.guardian_name, patient.guardian_email, "do responsável legal"
    else:
        name, email, who = patient.full_name, patient.email, "do paciente"
    name, email = (name or "").strip(), (email or "").strip().lower()
    if not name or not email:
        raise DocumentDomainError(f"Complete o nome e o e-mail {who} no cadastro. O código da assinatura vai para lá.")
    return role, name, email


def _tokens(document: GeneratedDocument):
    from apps.communications.models import PublicCommunicationActionToken

    return PublicCommunicationActionToken.objects.filter(
        document=document, purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_SIGNATURE
    )


def issue_signature_token(request: DocumentSignatureRequest, *, ttl_hours: int = REQUEST_DAYS * 24) -> str:
    from apps.communications.models import PublicCommunicationActionToken

    _, raw = PublicCommunicationActionToken.issue(
        owner=request.document.owner,
        patient=request.document.patient,
        document=request.document,
        purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_SIGNATURE,
        ttl_hours=ttl_hours,
        metadata={"signature_request_id": request.pk},
    )
    return raw


def signature_url(request: DocumentSignatureRequest) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/comunicacoes/acao/{issue_signature_token(request)}"


def _cancel(request: DocumentSignatureRequest) -> None:
    request.status = Status.CANCELED
    request.canceled_at = timezone.now()
    request.save(update_fields=["status", "canceled_at", "updated_at"])
    _tokens(request.document).filter(revoked_at__isnull=True).update(revoked_at=request.canceled_at)


def cancel_pending_signature(document: GeneratedDocument) -> bool:
    with transaction.atomic():
        request = document.signature_requests.select_for_update().filter(status=Status.PENDING).first()
        if request is None:
            return False
        _cancel(request)
        return True


def cancel_signature(*, actor, document: GeneratedDocument) -> None:
    ensure_document_access(actor=actor, document=document)
    if not cancel_pending_signature(document):
        raise DocumentDomainError("Não há pedido de assinatura em aberto para este documento.")


@transaction.atomic
def request_signature(
    *, actor, document: GeneratedDocument, signer: str | None = None, send_email: bool = False
) -> dict[str, object]:
    """Abre o pedido (ou renova o que está em aberto) e devolve um link novo."""

    ensure_document_access(actor=actor, document=document)
    # Trava o documento: dois cliques não abrem dois pedidos.
    document = GeneratedDocument.objects.select_for_update().get(pk=document.pk)
    if document.status != GeneratedDocument.Status.COMPLETED or not document.pdf_file:
        raise DocumentDomainError("Gere o PDF antes de pedir a assinatura.")
    if document.signature_requests.filter(status=Status.SIGNED).exists():
        raise DocumentDomainError("Este documento já foi assinado. Para mudar algo, emita outro.")
    role, name, email = _signer(document.patient, signer)
    current = document.signature_requests.filter(status=Status.PENDING).first()
    if current is not None and (
        current.state != Status.PENDING or (current.signer_role, current.signer_name, current.signer_email) != (role, name, email)
    ):
        _cancel(current)
        current = None
    if current is None:
        current = DocumentSignatureRequest(
            organization=document.organization,
            document=document,
            requested_by=actor,
            signer_role=role,
            signer_name=name,
            signer_email=email,
            document_hash=document.pdf_hash,
        )
    current.expires_at = timezone.now() + timedelta(days=REQUEST_DAYS)
    try:
        with transaction.atomic():
            current.save()
    except IntegrityError as exc:
        raise DocumentDomainError("Já existe um pedido de assinatura para este documento.") from exc
    url = signature_url(current)
    if send_email:
        _email_request(actor=actor, request=current, url=url)
    return {"url": url, "expires_at": current.expires_at, "days": REQUEST_DAYS, "email_sent": send_email}


def _email_request(*, actor, request: DocumentSignatureRequest, url: str) -> None:
    from apps.communications.models import Communication
    from apps.communications.services import create_communication
    from apps.patients.services.registration import clinic_display_name

    document = request.document
    first_name = request.signer_name.split()[0]
    communication = create_communication(
        owner=document.owner,
        created_by=actor,
        organization=document.organization,
        patient=document.patient,
        document=document,
        channel=Communication.Channel.EMAIL,
        category=Communication.Category.DOCUMENT_AVAILABLE,
        recipient_type=request.signer_role,
        subject="Documento para você assinar",
        body=(
            f"Olá, {first_name}!\n\n"
            f"{clinic_display_name(document.organization)} pede a sua assinatura no documento “{document.title}”. "
            f"Leia e assine por este link pessoal:\n\n{url}\n\n"
            f"O link vale por {REQUEST_DAYS} dias. Na hora de assinar, você recebe um código neste mesmo e-mail. "
            "Não repasse o link nem o código.\n\n"
            "Se você não reconhece este pedido, ignore esta mensagem."
        ),
        # Cada pedido de envio é uma mensagem nova: o link muda, e a anterior pode ter falhado.
        idempotency_key=f"document-signature:{request.pk}:email:{secrets.token_hex(8)}",
        source_event="document.signature_sent",
        source_object_type="documents.GeneratedDocument",
        source_object_id=str(document.pk),
    )
    recipient = communication.recipients.first()
    if recipient is None or recipient.destination.strip().lower() != request.signer_email:
        # Preferência "enviar ao responsável": o link iria para quem não vai assinar.
        raise DocumentDomainError(
            "As preferências de contato mandam os e-mails deste paciente para outra pessoa. Copie o link e envie a quem vai assinar."
        )


# --- Quem assina -----------------------------------------------------------------------


def request_for_token(token) -> DocumentSignatureRequest | None:
    from apps.communications.models import PublicCommunicationActionToken

    if token is None or token.purpose != PublicCommunicationActionToken.Purpose.DOCUMENT_SIGNATURE:
        return None
    request = (
        DocumentSignatureRequest.objects.select_related("document", "document__patient", "document__owner", "organization")
        .filter(pk=(token.metadata or {}).get("signature_request_id"), document_id=token.document_id)
        .exclude(status=Status.CANCELED)
        .first()
    )
    if request is None or request.document.status != GeneratedDocument.Status.COMPLETED:
        return None
    return request


def signature_payload(request: DocumentSignatureRequest) -> dict[str, object]:
    from apps.communications.services.privacy import mask_email

    return {
        "state": request.state,
        "title": request.document.title,
        "document_number": request.document.document_number,
        "signer_role": request.signer_role,
        "signer_name": request.signer_name,
        "email": mask_email(request.signer_email),
        "expires_at": request.expires_at,
        "signed_at": request.signed_at,
        "consent_text": CONSENT_TEXT,
        "code_minutes": CODE_MINUTES,
    }


def final_pdf(document: GeneratedDocument):
    """A versão assinada, quando existe; senão, o PDF original."""

    signed = next((item for item in document.signature_requests.all() if item.status == Status.SIGNED), None)
    return signed.signed_pdf if signed is not None else document.pdf_file


def open_for_signer(request: DocumentSignatureRequest):
    """Arquivo que a pessoa vê; a primeira abertura fica registrada na prova."""

    if request.status == Status.PENDING and request.viewed_at is None:
        DocumentSignatureRequest.objects.filter(pk=request.pk, viewed_at__isnull=True).update(viewed_at=timezone.now())
    file = final_pdf(request.document)
    file.open("rb")
    return file


def _lock_open(pk: int) -> DocumentSignatureRequest:
    request = (
        DocumentSignatureRequest.objects.select_for_update(of=("self",))
        .select_related("document", "document__patient", "document__owner", "organization")
        .get(pk=pk)
    )
    if request.state != Status.PENDING:
        raise SignatureError("Este pedido de assinatura não está mais em aberto. Fale com a clínica.")
    return request


def _digest(request: DocumentSignatureRequest, code: str) -> str:
    return salted_hmac("documents.signature.code", f"{request.public_id}:{code}", algorithm="sha256").hexdigest()


def send_code(request: DocumentSignatureRequest) -> None:
    from apps.communications.infrastructure.messaging.email import send_signature_code

    now = timezone.now()
    code = f"{secrets.randbelow(1_000_000):06d}"
    with transaction.atomic():
        request = _lock_open(request.pk)
        if request.code_sent_at and now - request.code_sent_at < timedelta(seconds=RESEND_SECONDS):
            raise SignatureError("Aguarde um minuto para pedir outro código.", "code")
        if request.codes_sent >= MAX_CODES:
            raise SignatureError("Muitos códigos pedidos. Peça um novo link à clínica.", "code")
        request.code_hash = _digest(request, code)
        request.code_sent_at = now
        request.code_expires_at = now + timedelta(minutes=CODE_MINUTES)
        request.code_attempts = 0
        request.codes_sent += 1
        request.save(
            update_fields=[
                "code_hash", "code_sent_at", "code_expires_at", "code_attempts", "codes_sent", "updated_at",
            ]
        )
    try:
        # Fora da transação: um SMTP lento não segura a trava.
        send_signature_code(
            recipient=request.signer_email,
            signer_name=request.signer_name,
            clinic_name=request.organization.name,
            document_title=request.document.title,
            code=code,
            minutes=CODE_MINUTES,
        )
    except Exception as exc:
        logger.warning("signature_code_send_failed", extra={"exception_type": exc.__class__.__name__})
        DocumentSignatureRequest.objects.filter(pk=request.pk).update(code_sent_at=None, code_hash="")
        raise SignatureError("Não foi possível enviar o código agora. Tente de novo em instantes.", "code") from exc


def _clean_name(value: str) -> str:
    name = re.sub(r"\s+", " ", value).strip()
    if len(name) > 255 or len(name.split()) < 2:
        raise SignatureError("Digite seu nome completo.", "name")
    return name


def _clean_cpf(request: DocumentSignatureRequest, value: str) -> str:
    cpf = re.sub(r"\D", "", value)
    try:
        validate_cpf(cpf)
    except ValidationError as exc:
        raise SignatureError("Confira o CPF.", "cpf") from exc
    patient = request.document.patient
    registered = patient.guardian_cpf if request.signer_role == Role.GUARDIAN else patient.cpf
    registered = re.sub(r"\D", "", registered or "")
    if registered and registered != cpf:
        raise SignatureError("Este CPF é diferente do que está no cadastro da clínica.", "cpf")
    return cpf


def _check_code(pk: int, code: str) -> str:
    """Cada erro conta, mesmo com a assinatura recusada: por isso a transação é só dela.

    Devolve o hash conferido, para a gravação recusar um código trocado nesse meio-tempo.
    """

    with transaction.atomic():
        request = _lock_open(pk)
        usable = bool(
            request.code_hash
            and request.code_expires_at
            and request.code_expires_at > timezone.now()
            and request.code_attempts < MAX_ATTEMPTS
        )
        valid = usable and constant_time_compare(request.code_hash, _digest(request, code.strip()))
        if usable and not valid:
            request.code_attempts += 1
            request.save(update_fields=["code_attempts", "updated_at"])
    if not valid:
        raise SignatureError("Código inválido ou vencido. Confira ou peça outro.", "code")
    return request.code_hash


def _original_bytes(request: DocumentSignatureRequest) -> bytes:
    with request.document.pdf_file.open("rb") as handle:
        content = handle.read()
    if GeneratedDocument.calculate_hash(content) != request.document_hash:
        logger.error("signature_document_changed", extra={"document_id": request.document_id})
        raise SignatureError("O documento mudou depois do pedido. Peça um novo link à clínica.")
    return content


def _finished(signature: DocumentSignatureRequest) -> bool:
    return signature.status == Status.SIGNED


def sign(
    signature: DocumentSignatureRequest,
    *,
    name: str,
    cpf: str,
    code: str,
    accepted: bool,
    drawing: Any = None,
    request=None,
) -> DocumentSignatureRequest:
    """Confere tudo, monta a versão assinada e grava a prova. Repetir não muda a primeira assinatura."""

    if _finished(signature):
        return signature
    if signature.state != Status.PENDING:
        raise SignatureError("Este pedido de assinatura não está mais em aberto. Fale com a clínica.")
    if signature.viewed_at is None:
        raise SignatureError("Abra e leia o documento antes de assinar.")
    signed_name = _clean_name(name)
    signed_cpf = _clean_cpf(signature, cpf)
    if not accepted:
        raise SignatureError("Marque que você leu e concorda.", "accepted")
    # Sem desenho, vale o nome digitado, em letra cursiva. Antes do código, para um desenho ruim não gastar tentativa.
    method = Method.TYPED if drawing is None else Method.DRAWN
    try:
        ink = ink_from_name(signed_name) if drawing is None else ink_from_strokes(drawing)
    except ValidationError as exc:
        raise SignatureError(exc.messages[0], "signature") from exc
    checked = _check_code(signature.pk, code)

    context = extract_request_context(request)
    signed_at = timezone.now()
    signature.signed_name = signed_name
    signature.signed_cpf = signed_cpf
    signature.signed_at = signed_at
    signature.signed_ip = context.ip_address
    signature.signed_user_agent = (context.user_agent or "")[:255]
    signature.consent_version = CONSENT_VERSION
    signature.signature_method = method
    signature.signature_image = ink
    # O PDF é montado fora da trava, que fica só para gravar.
    try:
        content = _append(_original_bytes(signature), render_html_to_pdf(receipt_html(signature), renderer_cls=HTML))
    except SignatureError:
        raise
    except Exception as exc:
        logger.error("signature_receipt_failed", extra={"exception_type": exc.__class__.__name__})
        raise SignatureError("Não foi possível concluir a assinatura agora. Tente de novo em instantes.") from exc

    with transaction.atomic():
        document = GeneratedDocument.objects.select_for_update().get(pk=signature.document_id)
        current = DocumentSignatureRequest.objects.select_for_update().get(pk=signature.pk)
        if _finished(current):
            return current
        if current.state != Status.PENDING:
            raise SignatureError("Este pedido de assinatura não está mais em aberto. Fale com a clínica.")
        if current.code_hash != checked:
            raise SignatureError("Você pediu outro código. Use o mais novo.", "code")
        for field in (
            "signed_name", "signed_cpf", "signed_at", "signed_ip", "signed_user_agent", "consent_version",
            "signature_method", "signature_image",
        ):
            setattr(current, field, getattr(signature, field))
        current.status = Status.SIGNED
        current.code_hash = ""
        current.signed_pdf_hash = GeneratedDocument.calculate_hash(content)
        current.signed_pdf.save("assinado.pdf", ContentFile(content), save=False)
        current.save()
        document.signed_at = signed_at
        document.save(update_fields=["signed_at", "updated_at"])
        _audit(current, "signed", request)
    return current


@transaction.atomic
def decline(signature: DocumentSignatureRequest, *, reason: str = "", request=None) -> DocumentSignatureRequest:
    current = _lock_open(signature.pk)
    current.status = Status.DECLINED
    current.declined_at = timezone.now()
    current.decline_reason = re.sub(r"\s+", " ", reason).strip()[:500]
    current.code_hash = ""
    current.save(update_fields=["status", "declined_at", "decline_reason", "code_hash", "updated_at"])
    _audit(current, "declined", request)
    transaction.on_commit(lambda: _notify_declined(current))
    return current


def _notify_declined(signature: DocumentSignatureRequest) -> None:
    from apps.communications.services.system_notifications import notify_signature_declined

    notify_signature_declined(signature=signature)


def _audit(signature: DocumentSignatureRequest, operation: str, request) -> None:
    record_audit_event(
        action=AuditLog.Action.UPDATE,
        organization=signature.organization,
        resource=signature.document,
        resource_repr=f"Documento #{signature.document_id}",
        request=request,
        source=AUDIT_SOURCE,
        metadata={"operation": operation, "signature_request_id": signature.pk, "signer_role": signature.signer_role},
    )


# --- Comprovante -------------------------------------------------------------------------


def _append(original: bytes, receipt: bytes) -> bytes:
    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.append(BytesIO(original))
    writer.append(BytesIO(receipt))
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def _mask_cpf(cpf: str) -> str:
    return f"***.{cpf[3:6]}.{cpf[6:9]}-**"


def receipt_html(signature: DocumentSignatureRequest) -> str:
    """Página de comprovante. HTML simples: serve ao WeasyPrint e ao gerador de reserva."""

    from apps.communications.services.privacy import mask_email

    def when(value) -> str:
        if value is None:
            return "-"
        local = local_time(value, signature.organization)
        return f"{local:%d/%m/%Y às %H:%M:%S} (UTC{local:%z})"

    document = signature.document
    patient = document.patient
    role = "Paciente"
    if signature.signer_role == Role.GUARDIAN:
        role = f"Responsável legal por {patient.full_name}"
    rows = [
        ("Documento", f"{document.title} ({document.document_number})"),
        ("Clínica", signature.organization.name),
        ("Assinado por", signature.signed_name),
        ("Na condição de", role),
        ("Forma da assinatura", signature.get_signature_method_display()),
        ("CPF", _mask_cpf(signature.signed_cpf)),
        ("E-mail que recebeu o código", mask_email(signature.signer_email)),
        ("Pedido em", when(signature.created_at)),
        ("Documento aberto em", when(signature.viewed_at)),
        ("Assinado em", when(signature.signed_at)),
        ("Endereço IP", signature.signed_ip or "não informado"),
        ("Navegador", signature.signed_user_agent or "não informado"),
        ("Código do pedido", str(signature.public_id)),
        ("SHA-256 do documento original", signature.document_hash),
    ]
    lines = "".join(
        f"<p><b>{html.escape(label)}:</b> {html.escape(str(value), quote=True)}</p>" for label, value in rows
    )
    block = signature_block(
        name=signature.signed_name,
        lines=[
            f"{role} · CPF {_mask_cpf(signature.signed_cpf)}",
            f"Assinado em {local_time(signature.signed_at, signature.organization):%d/%m/%Y às %H:%M}",
        ],
        ink=signature.signature_image,
    )
    return f"""<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<style>
@page {{ size: A4; margin: 22mm; }}
body {{ font-family: 'DejaVu Sans', Helvetica, Arial, sans-serif; color: #1f2633; font-size: 10pt; line-height: 1.5; }}
h1 {{ font-size: 15pt; margin: 0; }}
p {{ margin: 3mm 0 0; font-size: 9pt; }}
{SIGNATURE_CSS}
.signature {{ margin: 2mm 0 8mm; }}
.evidence p {{ margin: 0; padding: 1.4mm 0 1.4mm 56mm; border-top: 0.2mm solid #e3e7ee; overflow: hidden; overflow-wrap: anywhere; }}
.evidence b {{ float: left; width: 54mm; margin-left: -56mm; font-weight: normal; color: #566074; }}
</style>
</head>
<body>
<h1>Comprovante de assinatura eletrônica</h1>
{block}
<div class="evidence">{lines}</div>
<p><b>Declaração aceita:</b> {html.escape(CONSENT_TEXT)}</p>
<p>Assinatura eletrônica simples, registrada pelo Elo Terapêutico e confirmada por código enviado ao e-mail.
Não usa certificado digital ICP-Brasil. O código SHA-256 identifica o arquivo original, guardado sem alteração.
O desenho da assinatura é só a aparência: a prova são os registros acima.</p>
</body>
</html>"""
