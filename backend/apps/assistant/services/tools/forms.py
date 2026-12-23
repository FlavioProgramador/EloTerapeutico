"""Ferramentas de formulários: pendências, envio, lembrete e rascunho de um novo."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from django.utils import timezone

from .base import MAX_ROWS, ToolContext, ToolError, _propose
from .parsing import _clean, _pick_by_name, fold
from .scope import _patient

QUESTION_TYPES = {
    "texto_curto": "short_text",
    "texto_longo": "long_text",
    "numero": "number",
    "data": "date",
    "lista": "select",
    "escolha_unica": "radio",
    "escolha_multipla": "checkbox",
    "escala": "scale",
    "titulo": "heading",
}
OPTION_TYPES = {"select", "radio", "checkbox"}
FORM_CATEGORIES = ("anamnese", "avaliacao", "evolucao", "questionario", "outro")
MAX_QUESTIONS = 40


def propor_formulario(ctx: ToolContext, args: dict) -> str:
    from apps.forms.services import patient_forms

    patient = _patient(ctx, args.get("paciente"))
    forms = patient_forms.sendable_forms(user=ctx.user, organization=ctx.organization).order_by("name")
    templates = patient_forms.sendable_templates(user=ctx.user, organization=ctx.organization).order_by("name")
    choice = _pick_by_name(
        [(form.name, ("form", form.pk, form.name)) for form in forms[:MAX_ROWS]]
        + [(template.name, ("template", template.pk, template.name)) for template in templates[:MAX_ROWS]],
        str(args.get("formulario") or ""),
        what="formulário",
    )
    by_email = not str(args.get("canal") or "email").lower().startswith("l")
    if by_email and not (patient.email or "").strip():
        raise ToolError("Esse paciente não tem e-mail no cadastro. Proponha pelo canal link, para o terapeuta enviar.")
    kind, pk, name = choice
    return _propose(
        ctx,
        kind="formulario",
        title="Enviar formulário",
        summary=[
            f"Para: {ctx.tokens.token(patient.pk)}",
            f"Formulário: {name}",
            "Canal: e-mail para o endereço do cadastro" if by_email else "Canal: link para você copiar e enviar",
        ],
        payload={"patient_id": patient.pk, "choice": {kind: pk}, "by_email": by_email},
    )


def _waiting(ctx: ToolContext):
    from apps.forms.services.responses import waiting_submissions

    return waiting_submissions(user=ctx.user, organization=ctx.organization)


def _link_state(expires_at, now: datetime) -> str:
    if expires_at is None or expires_at <= now:
        return "link vencido ou cancelado"
    return f"link vale até {timezone.localtime(expires_at):%d/%m}"


def formularios_pendentes(ctx: ToolContext, args: dict) -> str:
    from apps.forms.services.responses import tab_filter, visible_submissions

    rows = _waiting(ctx)
    patient = _patient(ctx, args.get("paciente"), required=False)
    if patient is not None:
        rows = rows.filter(patient=patient)
    wanted = " ".join(str(args.get("formulario") or "").split())
    if wanted:
        rows = rows.filter(form__name__icontains=wanted)
    now = timezone.now()
    total = rows.count()
    lines = []
    for submission in rows[:MAX_ROWS]:
        days = (now - submission.created_at).days
        lines.append(
            f"- {ctx.tokens.token(submission.patient_id)} · {submission.form.name} (envio {submission.pk}) · "
            f"enviado em {timezone.localtime(submission.created_at):%d/%m/%Y} (há {days} dia(s)) · "
            f"{_link_state(submission.link_expires_at, now)} · "
            + ("tem e-mail" if (submission.patient.email or "").strip() else "sem e-mail no cadastro")
        )
    new = visible_submissions(user=ctx.user, organization=ctx.organization).filter(tab_filter("new")).count()
    footer = f"Respostas novas esperando revisão do terapeuta (em Formulários): {new}."
    if not lines:
        return "Nenhum formulário enviado aguardando resposta.\n" + footer
    shown = f" (mostrando {len(lines)})" if total > len(lines) else ""
    return f"Formulários enviados sem resposta: {total}{shown}\n" + "\n".join(lines) + "\n" + footer


def propor_lembrete_formulario(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    pending = list(_waiting(ctx).filter(patient=patient)[:MAX_ROWS])
    if not pending:
        raise ToolError("Esse paciente não tem formulário aguardando resposta.")
    submission = pending[0]
    wanted = str(args.get("formulario") or "")
    if len(pending) > 1 or wanted.strip():
        submission = _pick_by_name([(item.form.name, item) for item in pending], wanted, what="formulário pendente")
    if not (patient.email or "").strip():
        raise ToolError(
            "Esse paciente não tem e-mail no cadastro. Sugira copiar um link novo no painel de respostas, em Formulários."
        )
    return _propose(
        ctx,
        kind="lembrete_formulario",
        title="Lembrar do formulário",
        summary=[
            f"Para: {ctx.tokens.token(patient.pk)}",
            f"Formulário: {submission.form.name}",
            f"Enviado em {timezone.localtime(submission.created_at):%d/%m/%Y}",
            "Canal: e-mail para o endereço do cadastro, com um link novo válido por 7 dias",
        ],
        payload={"patient_id": patient.pk, "submission_id": submission.pk},
    )


def _question(raw: Any, order: int) -> dict:
    if not isinstance(raw, dict):
        raise ToolError("Cada pergunta precisa de tipo e texto.")
    kind = QUESTION_TYPES.get(fold(str(raw.get("tipo") or "")).replace(" ", "_"))
    label = _clean(raw.get("texto"), 180)
    if kind is None:
        raise ToolError(f"Tipo de pergunta inválido. Use: {', '.join(QUESTION_TYPES)}.")
    if not label:
        raise ToolError("Uma das perguntas está sem texto.")
    field: dict[str, Any] = {
        "type": kind,
        "label": label,
        "help_text": _clean(raw.get("ajuda"), 255),
        "required": bool(raw.get("obrigatoria")) and kind != "heading",
        "order": order,
        "config": {},
    }
    if kind in OPTION_TYPES:
        given = raw.get("opcoes")
        options: list[Any] = given if isinstance(given, list) else []
        cleaned = list(dict.fromkeys(_clean(item, 120) for item in options[:20] if _clean(item, 120)))
        if len(cleaned) < 2:
            raise ToolError(f'A pergunta "{label}" precisa de pelo menos duas opções.')
        field["config"] = {"options": cleaned}
    if kind == "scale":
        field["config"] = {"min": 0, "max": 10, "step": 1}
    return field


def propor_formulario_novo(ctx: ToolContext, args: dict) -> str:
    name = _clean(args.get("nome"), 120)
    if len(name) < 3:
        raise ToolError("Dê um nome ao formulário.")
    raw = args.get("perguntas")
    if not isinstance(raw, list) or not raw:
        raise ToolError("Escreva as perguntas do formulário.")
    fields = [_question(item, index) for index, item in enumerate(raw[:MAX_QUESTIONS], start=1)]
    if all(field["type"] == "heading" for field in fields):
        raise ToolError("O formulário precisa de ao menos uma pergunta além dos títulos.")
    category = str(args.get("categoria") or "outro")
    questions = [field for field in fields if field["type"] != "heading"]
    return _propose(
        ctx,
        kind="criar_formulario",
        title="Novo formulário",
        summary=[
            f"Nome: {name}",
            f"{len(questions)} pergunta(s)" + (f", {len(fields) - len(questions)} título(s)" if len(fields) > len(questions) else ""),
            *[f"• {field['label']}" for field in questions[:6]],
            *(["• …"] if len(questions) > 6 else []),
            "Abre no editor de formulários para você revisar. Nada é salvo antes disso.",
        ],
        payload={
            "name": name,
            "description": _clean(args.get("descricao"), 500),
            "category": category if category in FORM_CATEGORIES else "outro",
            "fields": fields,
        },
    )
