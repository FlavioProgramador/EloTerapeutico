"""Rascunho de evolução a partir das anotações da sessão.

A Lia só reorganiza o que o terapeuta escreveu: não acrescenta fatos,
hipóteses, diagnóstico, CID nem conduta. O resultado nunca é salvo aqui;
volta para o editor como texto a revisar, e só vira evolução quando o
terapeuta salva pela tela de sempre.

As anotações saem para o provedor de IA, então o recurso fica desligado até o
dono da clínica ligar (``OrganizationSettings.ai_clinical_drafts_enabled``).
Antes de sair, o texto perde nome de pacientes, CPF, e-mail e telefone.
Nem as anotações nem o rascunho vão para log, histórico ou auditoria.
"""

from __future__ import annotations

import re

from .assistant import AssistantInputError, redact
from .context import PatientTokens
from .conversations import tokenize_names
from .providers import complete

MIN_NOTES_CHARS = 20
MAX_NOTES_CHARS = 6000

SECTIONS = (
    "Relato e temas trazidos",
    "Intervenções e manejo",
    "Observações do terapeuta",
    "Encaminhamentos e próximos passos",
)
MISSING = "Não registrado nas anotações."

SYSTEM_PROMPT = f"""Você é a Lia, assistente administrativa de um consultório de psicologia.
Sua única tarefa agora é REORGANIZAR as anotações do terapeuta em um rascunho de evolução de sessão, em português do Brasil.

Regras obrigatórias:
- Use somente o que está nas anotações. Não invente, não complete e não deduza nada: nenhum fato, fala, sentimento, hipótese, diagnóstico, CID, escala, medicação ou conduta que não esteja escrito.
- Não faça interpretação clínica nem recomendação. Se as anotações trazem uma hipótese do terapeuta, mantenha como hipótese do terapeuta, com as palavras dele.
- Pode corrigir ortografia, juntar frases soltas e trocar abreviações óbvias por palavras, sem mudar o sentido.
- Pacientes aparecem como marcadores como [P1]; mantenha o marcador. Não tente adivinhar nomes.
- Escreva em terceira pessoa, tom técnico e sóbrio, sem adjetivos que não estejam nas anotações.
- Organize nestas seções, nesta ordem, cada uma com o título seguido de dois-pontos numa linha própria: {"; ".join(SECTIONS)}.
- Seção sem nada nas anotações recebe exatamente: "{MISSING}"
- Responda só com o rascunho, sem introdução nem comentário final."""

_MARKER = re.compile(r"\[P\d+\]")
_SENTENCE_START = re.compile(r"(^|[.!?:]\s+|\n\s*)$")


def _refer(draft: str, marker: str, gender: str) -> str:
    """Troca o marcador do paciente por "a paciente"/"o paciente"/"paciente",
    com maiúscula no começo de frase. O gênero fica aqui; não vai para a IA."""

    word = {"F": "a paciente", "M": "o paciente"}.get(gender or "", "paciente")
    parts = draft.split(marker)
    out = parts[0]
    for rest in parts[1:]:
        out += (word[:1].upper() + word[1:]) if _SENTENCE_START.search(out) else word
        out += rest
    return out


def build_evolution_draft(*, notes: str, patient, user, organization, membership) -> dict:
    """Devolve ``{"draft", "redactions"}``. Levanta ``AssistantInputError`` para
    anotações vazias ou longas demais, e os erros do provedor seguem adiante."""

    notes = (notes or "").strip()
    if len(notes) < MIN_NOTES_CHARS:
        raise AssistantInputError("Escreva algumas anotações da sessão para a Lia organizar.")
    if len(notes) > MAX_NOTES_CHARS:
        raise AssistantInputError(f"As anotações passam de {MAX_NOTES_CHARS} caracteres. Resuma ou divida em partes.")

    tokens = PatientTokens()
    # O paciente da evolução é sempre [P1], mesmo que o nome não apareça escrito.
    own = tokens.token(patient.pk)
    cleaned, named = tokenize_names(notes, user=user, organization=organization, membership=membership, tokens=tokens)
    cleaned, redactions = redact(cleaned)

    completion = complete(
        [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"Paciente desta evolução: {own}.\n\nAnotações:\n{cleaned}"},
        ],
        temperature=0.1,
    )
    draft = (completion.content or "").strip()
    if not draft:
        raise AssistantInputError("A Lia não conseguiu montar o rascunho. Tente de novo.")
    # Outros marcadores ficam como estão, para o terapeuta conferir de quem se trata.
    draft = _refer(draft, own, getattr(patient, "gender", ""))
    return {
        "draft": draft,
        "redactions": redactions + named,
        "other_patients": bool(_MARKER.search(draft)),
    }


# --- chave da clínica --------------------------------------------------------


def clinical_drafts_enabled(organization) -> bool:
    if organization is None:
        return False
    from apps.organizations.models import OrganizationSettings

    return OrganizationSettings.objects.filter(organization=organization, ai_clinical_drafts_enabled=True).exists()


def may_manage_clinical_drafts(membership) -> bool:
    """Só o dono: é ele quem responde pelos dados da clínica."""

    from apps.organizations.models import OrganizationMembership

    return bool(
        membership is not None and membership.is_active and membership.role == OrganizationMembership.Role.OWNER
    )


def set_clinical_drafts(*, organization, enabled: bool) -> bool:
    from apps.organizations.models import OrganizationSettings

    settings_row, _ = OrganizationSettings.objects.get_or_create(organization=organization)
    if settings_row.ai_clinical_drafts_enabled != enabled:
        settings_row.ai_clinical_drafts_enabled = enabled
        settings_row.save(update_fields=["ai_clinical_drafts_enabled", "updated_at"])
    return enabled
