"""Regras da Lia: o que ela faz, o que ela não faz e o que nunca sai do sistema."""

from __future__ import annotations

import re
from dataclasses import dataclass

from django.conf import settings

from apps.billing.services.features import can_use_feature
from apps.core.exceptions.public import PublicError

from .providers import chat_completion, provider_config

ASSISTANT_NAME = "Lia"
MAX_MESSAGES = 12
MAX_MESSAGE_CHARS = 6000
MAX_TOTAL_CHARS = 16000


@dataclass(frozen=True)
class Task:
    key: str
    title: str
    description: str
    instruction: str
    placeholder: str


TASKS: dict[str, Task] = {
    task.key: task
    for task in (
        Task(
            "mensagem",
            "Mensagem para paciente",
            "Lembretes, remarcações, boas-vindas e retornos.",
            "Redija uma mensagem curta, acolhedora e profissional para enviar a um "
            "paciente por WhatsApp ou e-mail. Use [NOME] no lugar do nome. Não "
            "inclua informação clínica. Se o terapeuta indicar um paciente específico "
            "e a ferramenta propor_mensagem estiver disponível, prepare também o "
            "envio para ele confirmar.",
            "Ex.: lembrete da sessão de quinta às 15h, com pedido de confirmação",
        ),
        Task(
            "organizar",
            "Organizar anotações",
            "Transforma anotações soltas em tópicos para você revisar.",
            "Organize as anotações do terapeuta em tópicos claros: Temas trazidos, "
            "O que foi trabalhado, Combinados e Próximos passos. Use apenas o que "
            "está no texto: não acrescente fatos, hipóteses diagnósticas, "
            "classificações (CID/DSM) nem condutas.",
            "Cole aqui suas anotações, sem nome, CPF ou contato do paciente",
        ),
        Task(
            "documento",
            "Texto de documento",
            "Declarações, contratos terapêuticos e comunicados.",
            "Redija o texto de um documento administrativo do consultório (por "
            "exemplo declaração de comparecimento, contrato terapêutico ou aviso de "
            "férias). Deixe campos variáveis entre colchetes, como [DATA]. Não "
            "emita laudos, atestados de diagnóstico nem pareceres.",
            "Ex.: contrato terapêutico com regras de falta e reposição",
        ),
        Task(
            "psicoeducacao",
            "Material psicoeducativo",
            "Explicações simples sobre temas gerais para entregar ao paciente.",
            "Escreva um material psicoeducativo em linguagem simples, para o "
            "terapeuta revisar antes de entregar. Fale do tema de forma geral, sem "
            "personalizar para um caso e sem recomendar medicação.",
            "Ex.: o que é higiene do sono, em tópicos curtos",
        ),
        Task(
            "relatorio",
            "Relatório do mês",
            "Resumo de atendimentos e financeiro para você acompanhar o consultório.",
            "Escreva um relatório administrativo do consultório com números reais: "
            "use as ferramentas de comparecimento e resumo financeiro (ou o resumo de "
            "dados) para o período pedido, compare com o período anterior quando fizer "
            "sentido e termine com 2 ou 3 pontos de atenção práticos (por exemplo "
            "cobranças vencidas ou faltas). Não cite nomes de pacientes nem dados "
            "clínicos. Se um número não estiver disponível, diga.",
            "Ex.: relatório de novembro comparado com outubro",
        ),
        Task(
            "livre",
            "Conversa livre",
            "Gestão do consultório, escrita e organização.",
            "Ajude com dúvidas de gestão do consultório, escrita e organização, "
            "com consultas aos dados e propostas de ação quando pedirem.",
            "Pergunte o que quiser sobre o dia a dia do consultório",
        ),
    )
}

SYSTEM_PROMPT = (
    f"Você é a {ASSISTANT_NAME}, assistente do consultório no Elo Terapêutico, uma "
    "plataforma usada por psicólogos e terapeutas no Brasil. Responda sempre em "
    "português do Brasil, com tom acolhedor e profissional, de forma objetiva.\n"
    "Regras que você nunca quebra:\n"
    "1. Você não faz diagnóstico, não sugere hipótese diagnóstica, CID ou DSM, não "
    "prescreve nem comenta medicação e não decide conduta clínica. Se pedirem, "
    "explique com gentileza que essa decisão é do profissional e ofereça ajuda com "
    "a escrita.\n"
    "2. Tudo o que você produz é rascunho para o terapeuta revisar.\n"
    "3. Não invente fatos sobre pacientes. Use só o que foi escrito.\n"
    "4. Não peça nem repita nome completo, CPF, telefone, e-mail ou endereço de "
    "pacientes; use marcadores como [NOME].\n"
    "5. Em risco à vida (ideação suicida, violência), lembre que o profissional deve "
    "seguir o protocolo de crise e citar o CVV (188) e o SAMU (192), sem conduzir o "
    "caso.\n"
    "Escreva em texto simples, sem Markdown: nada de asteriscos, # ou crases, "
    "porque o texto vai ser colado no WhatsApp ou em documentos. Para listas, use "
    "hífen no início da linha. Parágrafos curtos."
)

_REDACTIONS = (
    (re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b"), "[CPF removido]"),
    (re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+"), "[e-mail removido]"),
    (
        re.compile(r"(?<!\d)(\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}(?!\d)"),
        "[telefone removido]",
    ),
)


def redact(text: str) -> tuple[str, int]:
    """Remove CPF, e-mail e telefone antes de o texto sair do sistema."""

    total = 0
    for pattern, replacement in _REDACTIONS:
        text, count = pattern.subn(replacement, text)
        total += count
    return text, total


class AssistantInputError(PublicError, ValueError):
    pass


def plan_allows(user) -> bool:
    if not getattr(settings, "ASSISTANT_REQUIRE_PLAN_FEATURE", True):
        return True
    return can_use_feature(user, "ai")


def status_for(user) -> dict:
    config = provider_config()
    return {
        "name": ASSISTANT_NAME,
        "configured": config is not None,
        "allowed": plan_allows(user),
        "provider": config.label if config else None,
        "tasks": [
            {
                "key": task.key,
                "title": task.title,
                "description": task.description,
                "placeholder": task.placeholder,
            }
            for task in TASKS.values()
        ],
    }


def reply(*, task_key: str, messages: list[dict]) -> dict:
    task = TASKS.get(task_key or "livre")
    if task is None:
        raise AssistantInputError("Escolha uma das tarefas da Lia.")
    if not messages or len(messages) > MAX_MESSAGES:
        raise AssistantInputError("A conversa ficou longa demais. Comece uma nova.")

    cleaned: list[dict[str, str]] = []
    redactions = 0
    total_chars = 0
    for message in messages:
        role = message.get("role") if isinstance(message, dict) else None
        content = message.get("content") if isinstance(message, dict) else None
        if role not in ("user", "assistant") or not isinstance(content, str):
            raise AssistantInputError("Mensagem em formato inválido.")
        content = content.strip()[:MAX_MESSAGE_CHARS]
        if not content:
            continue
        if role == "user":
            content, count = redact(content)
            redactions += count
        total_chars += len(content)
        cleaned.append({"role": role, "content": content})
    if not cleaned or cleaned[-1]["role"] != "user":
        raise AssistantInputError("Escreva o que você precisa.")
    if total_chars > MAX_TOTAL_CHARS:
        raise AssistantInputError("O texto ficou longo demais. Envie em partes menores.")

    system = f"{SYSTEM_PROMPT}\n\nTarefa atual: {task.instruction}"
    text = chat_completion([{"role": "system", "content": system}, *cleaned])
    return {"reply": text, "redactions": redactions, "task": task.key}
