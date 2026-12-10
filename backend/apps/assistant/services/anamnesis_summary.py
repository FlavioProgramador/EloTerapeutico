"""Resumo de uma anamnese respondida pelo paciente, para a primeira sessão.

A Lia só reorganiza o que o paciente respondeu: não interpreta, não levanta
hipótese, diagnóstico, CID nem conduta. As perguntas sem resposta são listadas
pelo sistema, sem IA. Nada é salvo; o texto volta para o terapeuta conferir.

Usa a mesma chave da clínica do rascunho de evolução
(``OrganizationSettings.ai_clinical_drafts_enabled``) e as mesmas travas:
nomes de pacientes viram [P1], CPF, e-mail e telefone saem antes do envio, e
nem as respostas nem o resumo vão para log ou histórico.
"""

from __future__ import annotations

import re

from .assistant import AssistantInputError, redact
from .context import PatientTokens
from .conversations import tokenize_names
from .evolution_draft import refer_to_patient
from .providers import complete

MAX_CHARS = 8000

SECTIONS = (
    "Motivo da procura",
    "Histórico e contexto relatados",
    "Rotina, saúde e hábitos relatados",
    "O que espera da terapia",
)
MISSING = "Não respondido no formulário."

SYSTEM_PROMPT = f"""Você é a Lia, assistente administrativa de um consultório de psicologia.
Sua única tarefa agora é RESUMIR as respostas que o paciente deu a um formulário de anamnese, para o terapeuta ler antes da primeira sessão, em português do Brasil.

Regras obrigatórias:
- Use somente o que está nas respostas. Não invente, não complete e não deduza nada: nenhum fato, sentimento, hipótese, diagnóstico, CID, escala, risco, medicação ou conduta que não esteja escrito.
- Não interprete nem recomende. Não sugira temas, técnicas ou encaminhamentos.
- Atribua tudo ao paciente ("relata", "informa", "diz que"), em terceira pessoa, tom técnico e sóbrio.
- Pode juntar respostas sobre o mesmo assunto e corrigir ortografia, sem mudar o sentido.
- Pacientes aparecem como marcadores como [P1]; mantenha o marcador. Não tente adivinhar nomes.
- Organize nestas seções, nesta ordem, cada uma com o título seguido de dois-pontos numa linha própria: {"; ".join(SECTIONS)}.
- Seção sem nada nas respostas recebe exatamente: "{MISSING}"
- Responda só com o resumo, sem introdução nem comentário final."""

_MARKER = re.compile(r"\[P\d+\]")


def _answer_text(value) -> str:
    if value is None or value == "" or value == []:
        return ""
    if isinstance(value, bool):
        return "Sim" if value else "Não"
    if isinstance(value, list):
        return ", ".join(str(item) for item in value)
    return str(value)


def questionnaire(answers: list[dict]) -> tuple[str, list[str]]:
    """Texto "pergunta: resposta" e a lista das perguntas sem resposta."""

    lines: list[str] = []
    unanswered: list[str] = []
    for answer in answers:
        if answer.get("type") == "heading":
            lines.append(f"\n## {answer['label']}")
            continue
        text = _answer_text(answer.get("value")).strip()
        if not text:
            unanswered.append(answer["label"])
            continue
        lines.append(f"- {answer['label']}: {text}")
    return "\n".join(lines).strip(), unanswered


def is_summarizable(submission) -> bool:
    """Escalas já têm pontuação; resumir com IA não ajuda e pode confundir."""

    template = getattr(submission.form, "source_template", None)
    scale_key = str(getattr(template, "scale_key", "") or "") if template is not None else ""
    return not scale_key


def build_anamnesis_summary(*, submission, answers: list[dict], user, organization, membership) -> dict:
    """Devolve ``{"summary", "redactions", "other_patients", "unanswered"}``."""

    if not is_summarizable(submission):
        raise AssistantInputError("Escalas já trazem a pontuação; o resumo da Lia é para anamneses e questionários.")
    text, unanswered = questionnaire(answers)
    if not text:
        raise AssistantInputError("O paciente não respondeu nenhuma pergunta para a Lia resumir.")
    if len(text) > MAX_CHARS:
        raise AssistantInputError("As respostas são longas demais para resumir de uma vez.")

    patient = submission.patient
    tokens = PatientTokens()
    own = tokens.token(patient.pk)
    cleaned, named = tokenize_names(text, user=user, organization=organization, membership=membership, tokens=tokens)
    cleaned, redactions = redact(cleaned)

    completion = complete(
        [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"Paciente: {own}.\n\nRespostas do formulário:\n{cleaned}"},
        ],
        temperature=0.1,
    )
    summary = (completion.content or "").strip()
    if not summary:
        raise AssistantInputError("A Lia não conseguiu montar o resumo. Tente de novo.")
    summary = refer_to_patient(summary, own, getattr(patient, "gender", ""))
    return {
        "summary": summary,
        "redactions": redactions + named,
        "other_patients": bool(_MARKER.search(summary)),
        "unanswered": unanswered,
    }
