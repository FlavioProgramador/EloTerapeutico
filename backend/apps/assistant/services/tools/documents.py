"""Ferramentas de documentos: rascunho por modelo, pendências, envio e modelo novo."""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any

from django.utils import timezone

from .base import MAX_ROWS, ToolContext, ToolError, _propose
from .parsing import _clean, _pick_by_name, fold
from .scope import _patient

DOCUMENT_LINK_HOURS = 72
DOCUMENT_TYPES = {
    "declaracao": "declaration",
    "relatorio": "report",
    "encaminhamento": "referral",
    "atestado": "certificate",
    "termo": "consent",
    "recibo": "receipt",
    "outro": "other",
}
DOCUMENT_TYPE_LABELS = {
    "declaration": "Declaração",
    "report": "Relatório",
    "referral": "Encaminhamento",
    "certificate": "Atestado",
    "consent": "Termo de consentimento",
    "receipt": "Recibo",
    "other": "Outro",
}
MAX_TEMPLATE_CHARS = 12_000


def propor_documento(ctx: ToolContext, args: dict) -> str:
    from apps.documents.models import DocumentTemplate
    from apps.documents.selectors import owned_templates

    patient = _patient(ctx, args.get("paciente"))
    templates = owned_templates(owner=ctx.user, organization=ctx.organization).filter(
        status=DocumentTemplate.Status.ACTIVE, archived_at__isnull=True
    )
    template = _pick_by_name(
        [(item.name, item) for item in templates.order_by("name")[:MAX_ROWS]],
        str(args.get("modelo") or ""),
        what="modelo de documento",
    )
    from apps.documents.services.placeholders import uses_session

    if uses_session(template.content, template.header_content, template.footer_content):
        # Precisa da data de uma sessão realizada: sem ela o documento sairia em branco.
        raise ToolError(
            f'O modelo "{template.name}" usa a data da sessão. '
            "Emita pela sessão realizada na agenda, em Gerar documento."
        )
    title = " ".join(str(args.get("titulo") or "").split())[:200]
    payload: dict[str, Any] = {"template_public_id": str(template.public_id), "patient_id": patient.pk}
    if title:
        payload["title"] = title
    return _propose(
        ctx,
        kind="documento",
        title="Preparar documento",
        summary=[
            f"Paciente: {ctx.tokens.token(patient.pk)}",
            f"Modelo: {template.name}",
            "Cria um rascunho com os dados do cadastro. Você revisa o texto antes de gerar o PDF.",
        ],
        payload=payload,
    )


def _issued(ctx: ToolContext):
    from apps.documents.models import GeneratedDocument
    from apps.documents.selectors import generated_documents_for_user, with_delivery

    return with_delivery(
        generated_documents_for_user(user=ctx.user, organization=ctx.organization).exclude(
            status__in=(GeneratedDocument.Status.ARCHIVED, GeneratedDocument.Status.CANCELLED)
        )
    ).filter(patient__isnull=False)


def _email_state(patient) -> str:
    return "tem e-mail" if (patient.email or "").strip() else "sem e-mail no cadastro"


def documentos_pendentes(ctx: ToolContext, args: dict) -> str:
    from apps.documents.models import GeneratedDocument

    Status = GeneratedDocument.Status
    rows = _issued(ctx)
    patient = _patient(ctx, args.get("paciente"), required=False)
    if patient is not None:
        rows = rows.filter(patient=patient)
    now = timezone.now()
    link_limit = now - timedelta(hours=DOCUMENT_LINK_HOURS)

    def line(document, detail: str) -> str:
        return f"- {ctx.tokens.token(document.patient_id)} · {document.title} ({document.document_number}) · {detail}"

    drafts = rows.filter(status__in=(Status.DRAFT, Status.FAILED)).order_by("updated_at")
    unsent = rows.filter(status=Status.COMPLETED, shared_at__isnull=True).order_by("generated_at")
    waiting = rows.filter(status=Status.COMPLETED, shared_at__isnull=False, downloaded_at__isnull=True).order_by(
        "shared_at"
    )
    sections = []
    draft_lines = [
        line(
            item,
            ("falhou ao gerar o PDF" if item.status == Status.FAILED else "rascunho")
            + f" desde {timezone.localtime(item.updated_at):%d/%m/%Y} (há {(now - item.updated_at).days} dia(s))",
        )
        for item in drafts[:MAX_ROWS]
    ]
    if draft_lines:
        sections.append(f"Rascunhos sem PDF: {drafts.count()}\n" + "\n".join(draft_lines))
    unsent_lines = [
        line(
            item,
            f"PDF gerado em {timezone.localtime(item.generated_at or item.updated_at):%d/%m/%Y}, ainda não enviado · "
            + _email_state(item.patient),
        )
        for item in unsent[:MAX_ROWS]
    ]
    if unsent_lines:
        sections.append(f"PDFs não enviados ao paciente: {unsent.count()}\n" + "\n".join(unsent_lines))
    waiting_lines = [
        line(
            item,
            f"link enviado em {timezone.localtime(item.shared_at):%d/%m/%Y}, ainda não baixado · "
            + ("link vencido" if item.shared_at <= link_limit else "link ainda vale")
            + " · "
            + _email_state(item.patient),
        )
        for item in waiting[:MAX_ROWS]
    ]
    if waiting_lines:
        sections.append(f"Enviados e não baixados pelo paciente: {waiting.count()}\n" + "\n".join(waiting_lines))
    if not sections:
        return "Nenhum documento pendente: não há rascunho parado nem PDF esperando envio ou download."
    return "\n\n".join(sections)


def propor_envio_documento(ctx: ToolContext, args: dict) -> str:
    from apps.documents.models import GeneratedDocument

    patient = _patient(ctx, args.get("paciente"))
    ready = list(
        _issued(ctx)
        .filter(patient=patient, status=GeneratedDocument.Status.COMPLETED)
        .exclude(pdf_file="")
        .order_by("-generated_at")[:MAX_ROWS]
    )
    if not ready:
        raise ToolError("Esse paciente não tem documento com PDF gerado. Gere o PDF em Documentos antes de enviar.")
    document = ready[0]
    wanted = str(args.get("documento") or "")
    if len(ready) > 1 or wanted.strip():
        document = _pick_by_name(
            [(f"{item.title} {item.document_number}", item) for item in ready], wanted, what="documento"
        )
    if not (patient.email or "").strip():
        raise ToolError(
            "Esse paciente não tem e-mail no cadastro. Sugira copiar o link do documento em Documentos, aba Emitidos."
        )
    summary = [
        f"Para: {ctx.tokens.token(patient.pk)}",
        f"Documento: {document.title} ({document.document_number})",
        f"Canal: e-mail com link pessoal, válido por {DOCUMENT_LINK_HOURS} horas",
    ]
    if document.shared_at:
        summary.append(f"Já enviado antes, em {timezone.localtime(document.shared_at):%d/%m/%Y}")
    return _propose(
        ctx,
        kind="enviar_documento",
        title="Enviar documento",
        summary=summary,
        payload={"patient_id": patient.pk, "document_public_id": str(document.public_id)},
    )


def propor_modelo_documento(ctx: ToolContext, args: dict) -> str:
    from django.core.exceptions import ValidationError

    from apps.documents.services.placeholders import ALLOWED_PLACEHOLDERS, validate_template_content

    name = _clean(args.get("nome"), 160)
    if len(name) < 3:
        raise ToolError("Dê um nome ao modelo.")
    content = str(args.get("conteudo") or "").replace("\r\n", "\n").strip()
    if len(content) > MAX_TEMPLATE_CHARS:
        raise ToolError(f"O texto passou de {MAX_TEMPLATE_CHARS} caracteres. Resuma.")
    try:
        content = validate_template_content(content)
    except ValidationError as exc:
        allowed = ", ".join("{{" + key + "}}" for key in sorted(ALLOWED_PLACEHOLDERS))
        raise ToolError(f"{exc.messages[0]} Campos automáticos aceitos: {allowed}.") from exc
    document_type = DOCUMENT_TYPES.get(fold(str(args.get("tipo") or "")), "other")
    fields = sorted(set(re.findall(r"{{\s*([a-zA-Z0-9_.]+)\s*}}", content)))
    return _propose(
        ctx,
        kind="criar_modelo_documento",
        title="Novo modelo de documento",
        summary=[
            f"Nome: {name}",
            f"Tipo: {DOCUMENT_TYPE_LABELS[document_type]}",
            f"Campos automáticos: {', '.join(fields)}" if fields else "Sem campos automáticos",
            "Abre no editor de modelos para você revisar. Nada é salvo antes disso.",
        ],
        payload={
            "name": name,
            "description": _clean(args.get("descricao"), 500),
            "category": DOCUMENT_TYPE_LABELS[document_type],
            "document_type": document_type,
            "content": content,
        },
    )
