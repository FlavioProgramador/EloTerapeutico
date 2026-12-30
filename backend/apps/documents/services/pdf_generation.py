"""Orquestração transacional da geração e persistência de PDFs."""

from __future__ import annotations

import html
import json
import logging
import re

from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone

from apps.documents.exceptions import DocumentDomainError
from apps.documents.infrastructure.pdf.renderer import HTML, render_html_to_pdf
from apps.documents.models import GeneratedDocument
from apps.documents.selectors.branding import active_branding
from apps.documents.services.access import ensure_document_access
from apps.documents.services.branded_layout import Identity, branded_html
from apps.documents.services.placeholders import render_safe_markdown
from apps.documents.services.professional_signatures import signature_of
from apps.documents.services.signature_block import SIGNATURE_CSS, local_time, signature_block

logger = logging.getLogger(__name__)


def build_document_html(document: GeneratedDocument) -> str:
    """Monta o HTML sanitizado utilizado pelo renderer técnico."""

    context = json.loads(document.context_snapshot or "{}")
    header = (
        render_safe_markdown(document.template_header_snapshot, context)
        if document.template_header_snapshot
        else ""
    )
    footer = (
        render_safe_markdown(document.template_footer_snapshot, context)
        if document.template_footer_snapshot
        else ""
    )
    number = html.escape(document.document_number, quote=True)
    signature = signature_html(document) if document.include_professional_identification_snapshot else ""
    body = center_titles(document.rendered_content)
    # Modelos que dispensam a identificação da clínica continuam no layout padrão.
    branding = (
        active_branding(document.organization) if document.include_clinic_identification_snapshot else None
    )
    if branding is not None:
        return branded_html(
            identity=Identity.load(branding),
            number=f"Documento {document.document_number}",
            body=body,
            signature=signature,
            header=header,
            footer=footer,
        )
    clinic = clinic_header_html(context) if document.include_clinic_identification_snapshot else ""
    template_header = f'<div class="template-header">{header}</div>' if header else ""
    template_footer = f'<div class="template-footer">{footer}</div>' if footer else ""
    # O gerador simples não tem rodapé: sem o bloco de assinatura, o número sairia só no WeasyPrint.
    plain_number = (
        "" if signature else f'<p class="doc-number" align="center"><font size="8" color="#8a94a6">{number}</font></p>'
    )
    return f"""<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<style>
@page {{
  size: A4; margin: 22mm 22mm 24mm;
  @bottom-center {{ content: "{number}  ·  página " counter(page) " de " counter(pages); font-size: 8pt; color: #8a94a6; }}
}}
body {{ font-family: 'DejaVu Sans', Helvetica, Arial, sans-serif; color: #1f2633; font-size: 10.5pt; line-height: 1.65; }}
header {{ text-align: center; padding-bottom: 5mm; margin-bottom: 9mm; border-bottom: 0.3mm solid #d5dbe5; }}
.clinic-name {{ font-size: 13pt; font-weight: bold; letter-spacing: 0.04em; color: #1f2633; }}
.clinic-line {{ font-size: 8.5pt; color: #6b7587; }}
header p {{ margin: 0; text-align: center; }} header hr, header br:last-child {{ display: none; }}
.template-header {{ color: #4a5568; margin-bottom: 8mm; }}
.template-footer {{ color: #6b7587; font-size: 9pt; margin-top: 10mm; }}
h1 {{ font-size: 15pt; text-align: center; letter-spacing: 0.06em; text-transform: uppercase; margin: 2mm 0 9mm; color: #1f2633; }}
h2 {{ font-size: 12.5pt; margin: 7mm 0 3mm; color: #1f2633; }}
h3 {{ font-size: 11pt; margin: 5mm 0 2mm; color: #1f2633; }}
p {{ margin: 0 0 3.5mm; text-align: justify; }}
ul {{ margin: 0 0 4mm; padding-left: 6mm; }} li {{ margin-bottom: 1.5mm; }}
.page-break {{ page-break-before: always; }}
{SIGNATURE_CSS}.doc-number, .after-title {{ display: none; }}
</style>
</head>
<body>
<header>{clinic}</header>
{template_header}
<main>{body}</main>
{signature}
{template_footer}
{plain_number}
</body>
</html>"""


def clinic_header_html(context: dict) -> str:
    """Nome da clínica e contato, centralizados (``align`` vale para o gerador simples)."""

    name = html.escape(context.get("clinica.nome", ""), quote=True)
    contact = " · ".join(
        html.escape(value, quote=True)
        for value in (context.get("clinica.endereco", ""), context.get("clinica.telefone", ""))
        if value
    )
    if not name:
        return ""
    line = f'<br><font size="8" color="#6b7587"><span class="clinic-line">{contact}</span></font>' if contact else ""
    return f'<p align="center"><b><span class="clinic-name">{name}</span></b>{line}<br></p><hr><br>'


def signature_html(document: GeneratedDocument) -> str:
    """Bloco do profissional. Só há traço quando ele mesmo escolheu incluir a assinatura ao gerar."""

    signed_at = document.professional_signed_at if document.professional_signature else None
    when = f" · {local_time(signed_at, document.organization):%d/%m/%Y às %H:%M}" if signed_at else ""
    registration = document.professional_registration_snapshot
    return signature_block(
        name=document.professional_name_snapshot,
        lines=[
            "Profissional" + (f" · {registration}" if registration else ""),
            f"Documento {document.document_number}{when}",
        ],
        ink=document.professional_signature,
    )


def center_titles(body: str) -> str:
    """Título do modelo centralizado também no gerador simples."""

    return re.sub(r"<h1>(.*?)</h1>", r'<h1 align="center">\1</h1><br class="after-title">', body)


def _professional_ink(*, document: GeneratedDocument, actor) -> str:
    """A assinatura cadastrada, que só a própria pessoa pode pôr em um documento dela."""

    if document.professional_id != actor.pk:
        raise DocumentDomainError("Só o profissional do documento pode incluir a própria assinatura.")
    signature = signature_of(user=actor, organization=document.organization)
    if signature is None:
        raise DocumentDomainError("Cadastre a sua assinatura em Configurações > Perfil antes de incluí-la.")
    return signature.image


def generate_pdf(*, document: GeneratedDocument, actor, include_signature: bool = False) -> GeneratedDocument:
    """Gera o PDF mantendo exclusão mútua e transições de estado consistentes.

    ``include_signature`` é a escolha explícita de quem gera; nunca é presumida.
    """

    with transaction.atomic():
        locked = GeneratedDocument.objects.select_for_update().get(pk=document.pk)
        ensure_document_access(actor=actor, document=locked)
        if locked.status == GeneratedDocument.Status.COMPLETED and locked.pdf_file:
            return locked
        if locked.status in (
            GeneratedDocument.Status.CANCELLED,
            GeneratedDocument.Status.ARCHIVED,
        ):
            raise DocumentDomainError("Este documento não pode ser gerado no status atual.")
        if locked.status == GeneratedDocument.Status.PROCESSING:
            raise DocumentDomainError("Este documento já está sendo processado.")
        locked.professional_signature = (
            _professional_ink(document=locked, actor=actor)
            if include_signature and locked.include_professional_identification_snapshot
            else ""
        )
        locked.professional_signed_at = timezone.now() if locked.professional_signature else None
        locked.status = GeneratedDocument.Status.PROCESSING
        locked.failure_reason = ""
        locked.save(
            update_fields=[
                "professional_signature", "professional_signed_at", "status", "failure_reason", "updated_at",
            ]
        )

    try:
        document = GeneratedDocument.objects.get(pk=document.pk)
        pdf_bytes = render_html_to_pdf(
            build_document_html(document),
            renderer_cls=HTML,
        )
    except Exception as exc:
        # Só o tipo: o texto da exceção pode trazer trechos do documento.
        logger.error("document_pdf_generation_failed type=%s", exc.__class__.__name__)
        GeneratedDocument.objects.filter(pk=document.pk).update(
            status=GeneratedDocument.Status.FAILED,
            failure_reason="Não foi possível gerar o PDF. Tente novamente.",
            updated_at=timezone.now(),
        )
        raise DocumentDomainError("Falha ao gerar o PDF do documento.") from exc

    with transaction.atomic():
        locked = GeneratedDocument.objects.select_for_update().get(pk=document.pk)
        ensure_document_access(actor=actor, document=locked)
        if locked.status != GeneratedDocument.Status.PROCESSING:
            raise DocumentDomainError("O estado do documento mudou durante a geração.")
        pdf_hash = GeneratedDocument.calculate_hash(pdf_bytes)
        generated_at = timezone.now()
        signature_hash = GeneratedDocument.calculate_hash(
            f"{pdf_hash}:{locked.professional_id}:{generated_at.isoformat()}".encode()
        )
        filename = f"{locked.document_number}.pdf"
        locked.pdf_file.save(filename, ContentFile(pdf_bytes), save=False)
        locked.pdf_hash = pdf_hash
        locked.signature_hash = signature_hash
        locked.generated_at = generated_at
        locked.status = GeneratedDocument.Status.COMPLETED
        locked.save(
            update_fields=[
                "pdf_file",
                "pdf_hash",
                "signature_hash",
                "generated_at",
                "status",
                "updated_at",
            ]
        )
        return locked
