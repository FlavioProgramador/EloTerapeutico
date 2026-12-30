"""Conversas salvas da Lia: criar, continuar, listar, buscar e apagar.

Uma rodada (``run_turn``) pode consultar dados com ferramentas e montar
propostas de ação antes de responder; os eventos saem em ordem para a tela
(status, pedaços do texto, nomes visíveis e o fim). ``send_message`` é a
mesma rodada sem pedaços, para quem quer só o JSON final.
"""

from __future__ import annotations

import json
import re
import unicodedata
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.assistant.models import AssistantConversation, AssistantMessage
from apps.organizations.permissions.capabilities import has_capability

from . import providers
from .assistant import (
    MAX_MESSAGE_CHARS,
    SYSTEM_PROMPT,
    TASKS,
    AssistantInputError,
    redact,
    screen_note,
)
from .context import WEEKDAYS, PatientTokens, build_context, detokenize, visible_patient_names
from .help import search_help
from .providers import AssistantProviderError, EmptyReply, ToolsUnsupported
from .tools import TOOLS_BY_NAME, Tool, ToolContext, run_tool, tools_for

HISTORY_MESSAGES = 12
SEARCH_LIMIT = 300
MAX_ROUNDS = 5
# Sem o aviso, o modelo que perdeu as ferramentas tenta chamá-las de novo e termina sem texto.
FINISH_NOTE = {
    "role": "user",
    "content": "Responda agora ao meu pedido com os dados já consultados, sem usar ferramentas. "
    "Se faltar algum dado, diga qual.",
}
MAX_CALLS_PER_ROUND = 6
ACTION_STATES = {"proposed", "done", "dismissed", "failed"}

DATA_RULES = (
    "Dados do consultório: abaixo há um resumo real, só para responder a este "
    "terapeuta. Pacientes aparecem como [P1], [P2]... Ao citar um paciente, use "
    "exatamente o marcador, sem inventar nomes. Use só os números informados; se "
    "algo não estiver no resumo, diga que não tem essa informação. Não há dados "
    "clínicos aqui (prontuário, evoluções, respostas de formulários, texto de "
    "documentos e mensagens ficam de fora) e você não deve pedir nem comentar "
    "esses conteúdos."
)

TOOL_RULES = (
    "Ferramentas: você pode consultar dados do consultório sob demanda e preparar "
    "ações. Use uma consulta quando a pergunta pedir algo que não está no resumo "
    "(outro período, um paciente específico, comparação entre meses). Para achar "
    "um paciente pelo nome use buscar_paciente; se vier mais de um, pergunte qual. "
    "Os nomes que o terapeuta digitou já chegam como [Pn]. Nunca invente id de "
    "sessão nem de cobrança: pegue em listar_sessoes e listar_cobrancas. Para agendar, remarcar, desmarcar, "
    "registrar como foram as sessões passadas, bloquear a agenda, cobrar, registrar pagamento recebido, mandar mensagem, preparar documento de modelo ou enviar formulário use as "
    "ferramentas propor_*. Elas não executam nada: criam um "
    "cartão que o terapeuta confirma. Por isso nunca diga que já fez; diga que "
    "preparou e que falta confirmar no cartão. Só diga que há um cartão quando a "
    "ferramenta confirmou que ele foi criado. Para cobrar ou "
    "avisar quem está com pagamento vencido, chame propor_lembretes_pagamento uma vez: ela já busca "
    "todos e escreve as mensagens. Antes de sugerir um "
    "horário, veja horarios_livres. Nunca decida sozinha se uma sessão foi realizada ou "
    "falta. Se faltar dado essencial (dia, hora, "
    "paciente), pergunte antes de propor. Para dúvidas de como usar o sistema, use "
    "ajuda_sistema."
)


class TurnInputError(AssistantInputError):
    pass


def conversations_for(*, user, organization):
    return AssistantConversation.objects.filter(owner=user, organization=organization)


def _fold(text: str) -> str:
    """Minúsculas e sem acento, para a busca."""

    normalized = unicodedata.normalize("NFKD", text or "")
    return "".join(char for char in normalized if not unicodedata.combining(char)).lower()


def _title_from(text: str) -> str:
    line = " ".join(text.split())
    return (line[:72] + "…") if len(line) > 72 else line


# --- nomes digitados viram marcadores ---------------------------------------

_ACCENTS = {
    "a": "aáàâãä",
    "e": "eéèêë",
    "i": "iíìîï",
    "o": "oóòôõö",
    "u": "uúùûü",
    "c": "cç",
    "n": "nñ",
}


def _name_pattern(name: str) -> re.Pattern:
    parts = []
    for char in _fold(" ".join(name.split())):
        if char == " ":
            parts.append(r"\s+")
        elif char in _ACCENTS:
            parts.append(f"[{_ACCENTS[char]}]")
        else:
            parts.append(re.escape(char))
    return re.compile(r"(?<!\w)" + "".join(parts) + r"(?!\w)", re.IGNORECASE)


def tokenize_names(text: str, *, user, organization, membership, tokens: PatientTokens) -> tuple[str, int]:
    """Troca nomes de pacientes digitados pelo terapeuta por [Pn].

    Vale nome completo, nome social, primeiro + último nome e o primeiro nome
    sozinho quando só um paciente ativo tem esse nome (e ele vem com inicial
    maiúscula, para não trocar palavras comuns).
    """

    if not text or organization is None or membership is None or not has_capability(membership, "patients.view"):
        return text, 0
    from apps.patients.models import Patient
    from apps.patients.selectors.patients import patients_accessible_to

    patients = list(
        patients_accessible_to(user, organization=organization, membership=membership)[:3000]
    )
    folded_text = _fold(text)
    first_names = Counter(
        _fold(p.full_name.split()[0]) for p in patients if p.full_name.split() and p.status == Patient.Status.ACTIVE
    )
    variants: list[tuple[str, int, bool]] = []
    for patient in patients:
        words = patient.full_name.split()
        names = {patient.full_name, patient.social_name or ""}
        if len(words) >= 3:
            names.add(f"{words[0]} {words[-1]}")
        for name in names:
            if len(name.strip()) >= 3:
                variants.append((name, patient.pk, False))
        if words and patient.status == Patient.Status.ACTIVE and len(words[0]) >= 3 and first_names[_fold(words[0])] == 1:
            variants.append((words[0], patient.pk, True))
    variants.sort(key=lambda item: -len(item[0]))

    count = 0
    for name, patient_id, single in variants:
        if _fold(name) not in folded_text:
            continue

        def replace(match: re.Match, patient_id=patient_id, single=single) -> str:
            nonlocal count
            if single and not match.group(0)[:1].isupper():
                return match.group(0)
            count += 1
            return tokens.token(patient_id)

        text = _name_pattern(name).sub(replace, text)
        folded_text = _fold(text)
    return text, count


# --- rodada --------------------------------------------------------------


@dataclass
class Turn:
    user: object
    organization: object
    membership: object
    task_key: str
    text: str
    redactions: int
    conversation: AssistantConversation
    tokens: PatientTokens
    messages: list[dict]
    sources_used: list[str]
    tools: list[Tool] = field(default_factory=list)
    ctx: ToolContext | None = None


def _now_line() -> str:
    now = timezone.localtime()
    return f"Agora: {WEEKDAYS[now.weekday()]} {now:%d/%m/%Y} {now:%H:%M} (horário de Brasília)."


def _load_actions(message: AssistantMessage) -> list[dict]:
    if not message.actions_data:
        return []
    try:
        value = json.loads(message.actions_data)
    except ValueError:
        return []
    return value if isinstance(value, list) else []


STATUS_WORDS = {"proposed": "aguardando confirmação", "done": "confirmada", "dismissed": "descartada", "failed": "falhou"}


# A nota acima vai só no histórico para a IA; às vezes o modelo a copia na resposta.
HISTORY_NOTE = re.compile(r"\s*\[Propostas desta resposta:[^\]]*\]")


def _history_content(message: AssistantMessage) -> str:
    actions = _load_actions(message)
    if message.role != AssistantMessage.Role.ASSISTANT or not actions:
        return message.content
    notes = "; ".join(f"{item.get('title')} ({STATUS_WORDS.get(str(item.get('status')), item.get('status'))})" for item in actions)
    return f"{message.content}\n[Propostas desta resposta: {notes}]"


def prepare_turn(*, user, organization, membership, task_key: str, message: str, conversation_id=None, sources=None, screen=None) -> Turn:
    task = TASKS.get(task_key or "livre")
    if task is None:
        raise TurnInputError("Escolha uma das tarefas da Lia.")
    text = (message or "").strip()[:MAX_MESSAGE_CHARS]
    if not text:
        raise TurnInputError("Escreva o que você precisa.")
    text, redactions = redact(text)

    if conversation_id:
        conversation = conversations_for(user=user, organization=organization).filter(pk=conversation_id).first()
        if conversation is None:
            raise TurnInputError("Conversa não encontrada.")
    else:
        conversation = AssistantConversation(owner=user, organization=organization, task=task.key, title="")

    tokens = PatientTokens(refs=dict(conversation.patient_refs or {}))
    text, _ = tokenize_names(text, user=user, organization=organization, membership=membership, tokens=tokens)
    if not conversation.title:
        conversation.title = _title_from(text)

    context, used = build_context(
        user=user, organization=organization, membership=membership, sources=sources, tokens=tokens
    )
    tools: list[Tool] = []
    ctx = None
    if getattr(settings, "ASSISTANT_TOOLS_ENABLED", True):
        if organization is not None and membership is not None:
            ctx = ToolContext(
                user=user, organization=organization, membership=membership, tokens=tokens, sources=set(sources or [])
            )
            tools = tools_for(ctx)
        else:
            tools = [TOOLS_BY_NAME["ajuda_sistema"]]

    system = f"{SYSTEM_PROMPT}\n\nTarefa atual: {task.instruction}\n\n{_now_line()}"
    if note := screen_note(screen):
        system = f"{system}\n\n{note}"
    if tools:
        system = f"{system}\n\n{TOOL_RULES}"
    if context:
        system = f"{system}\n\n{DATA_RULES}\n\n{context}"

    history = []
    if conversation.pk and not conversation._state.adding:
        previous = list(conversation.messages.order_by("-created_at", "-id")[:HISTORY_MESSAGES])
        history = [{"role": item.role, "content": _history_content(item)} for item in reversed(previous)]

    return Turn(
        user=user,
        organization=organization,
        membership=membership,
        task_key=task.key,
        text=text,
        redactions=redactions,
        conversation=conversation,
        tokens=tokens,
        messages=[{"role": "system", "content": system}, *history, {"role": "user", "content": text}],
        sources_used=used,
        tools=tools,
        ctx=ctx,
    )


def _names(turn: Turn) -> dict[str, str]:
    visible = visible_patient_names(
        user=turn.user, organization=turn.organization, membership=turn.membership, refs=turn.tokens.refs
    )
    return {token: visible[pid] for token, pid in turn.tokens.refs.items() if pid in visible}


def _call(messages: list[dict], tools: list[dict] | None, streaming: bool):
    """Uma rodada no provedor. Repassa pedaços como eventos e devolve a resposta."""

    if not streaming:
        return providers.complete(messages, tools=tools)
    result = None
    for kind, value in providers.stream(messages, tools=tools):
        if kind == "delta":
            yield {"type": "delta", "text": value}
        else:
            result = value
    return result


def public_actions(actions: list[dict], refs: dict[str, int], names: dict[int, str]) -> list[dict]:
    """Propostas para a tela: marcadores trocados por nomes que a pessoa pode ver."""

    result = []
    for action in actions:
        payload = dict(action.get("payload") or {})
        if isinstance(payload.get("body"), str):
            payload["body"] = detokenize(payload["body"], refs, names)
        # Itens de um cartão com várias linhas (sessões, por exemplo).
        if isinstance(payload.get("sessions"), list):
            payload["sessions"] = [
                {**item, "label": detokenize(str(item.get("label") or ""), refs, names)} for item in payload["sessions"]
            ]
        result.append(
            {
                **action,
                "summary": [detokenize(line, refs, names) for line in action.get("summary") or []],
                "payload": payload,
            }
        )
    return result


def run_turn(turn: Turn, *, streaming: bool = True) -> Iterator[dict]:
    """Executa a rodada e gera eventos. O último é ``done`` com a conversa salva."""

    messages = list(turn.messages)
    tools = list(turn.tools)
    known_tokens = len(turn.tokens.refs)
    if known_tokens:
        yield {"type": "names", "names": _names(turn)}

    final = ""
    for round_index in range(MAX_ROUNDS):
        last_round = round_index == MAX_ROUNDS - 1
        offer = [tool.spec() for tool in tools] if tools and not last_round else None
        if last_round:
            messages.append(FINISH_NOTE)
        try:
            completion = yield from _call(messages, offer, streaming)
        except ToolsUnsupported:
            if round_index > 0:
                raise AssistantProviderError("O serviço de IA recusou o pedido. Tente de novo.") from None
            # Modelo sem ferramentas: segue só com o resumo fixo.
            tools = []
            yield {"type": "reset"}
            try:
                completion = yield from _call(messages, None, streaming)
            except EmptyReply:
                messages.append(FINISH_NOTE)
                completion = yield from _call(messages, None, streaming)
        except EmptyReply:
            if turn.ctx and turn.ctx.actions:
                break  # A proposta já está pronta; só faltou o texto.
            if not last_round:
                messages.append(FINISH_NOTE)
            offer = None
            completion = yield from _call(messages, None, streaming)

        if completion.tool_calls and offer:
            if completion.content:
                yield {"type": "reset"}
            calls = completion.tool_calls[:MAX_CALLS_PER_ROUND]
            messages.append(
                {
                    "role": "assistant",
                    "content": completion.content or "",
                    "tool_calls": [
                        {"id": call.id, "type": "function", "function": {"name": call.name, "arguments": call.arguments or "{}"}}
                        for call in calls
                    ],
                }
            )
            for call in calls:
                tool = TOOLS_BY_NAME.get(call.name)
                yield {"type": "status", "text": tool.status if tool else "Consultando"}
                if turn.ctx is not None:
                    output = run_tool(turn.ctx, call.name, call.parsed_arguments(), tools)
                elif call.name == "ajuda_sistema":
                    output = search_help(str(call.parsed_arguments().get("pergunta") or ""))
                else:
                    output = "Sem clínica ativa: não há dados para consultar."
                messages.append({"role": "tool", "tool_call_id": call.id, "content": output[:6000]})
            if len(turn.tokens.refs) != known_tokens:
                known_tokens = len(turn.tokens.refs)
                yield {"type": "names", "names": _names(turn)}
            continue
        final = completion.content
        break

    actions = turn.ctx.actions if turn.ctx else []
    final = HISTORY_NOTE.sub("", final or "").strip()
    if not final:
        if not actions:
            raise AssistantProviderError("A Lia não conseguiu concluir agora. Tente de novo.")
        final = "Preparei o que você pediu. Confira os detalhes abaixo e confirme se estiver tudo certo."

    conversation = turn.conversation
    with transaction.atomic():
        conversation.patient_refs = turn.tokens.refs
        conversation.task = turn.task_key
        conversation.save()
        AssistantMessage.objects.create(conversation=conversation, role=AssistantMessage.Role.USER, content=turn.text)
        reply_message = AssistantMessage.objects.create(
            conversation=conversation,
            role=AssistantMessage.Role.ASSISTANT,
            content=final,
            actions_data=json.dumps(actions) if actions else "",
        )

    visible = visible_patient_names(
        user=turn.user, organization=turn.organization, membership=turn.membership, refs=turn.tokens.refs
    )
    yield {
        "type": "done",
        "conversation": summarize(conversation),
        "message_id": reply_message.pk,
        "reply": detokenize(final, turn.tokens.refs, visible),
        "actions": public_actions(actions, turn.tokens.refs, visible),
        "redactions": turn.redactions,
        "task": turn.task_key,
        "sources": turn.sources_used,
    }


def send_message(
    *,
    user,
    organization,
    membership,
    task_key: str,
    message: str,
    conversation_id=None,
    sources=None,
    screen=None,
) -> dict:
    turn = prepare_turn(
        user=user,
        organization=organization,
        membership=membership,
        task_key=task_key,
        message=message,
        conversation_id=conversation_id,
        sources=sources,
        screen=screen,
    )
    done: dict = {}
    for event in run_turn(turn, streaming=False):
        if event["type"] == "done":
            done = event
    done.pop("type", None)
    return done


def _store_outcomes(action: dict, status: str, result: dict) -> None:
    """No cartão de sessões, guarda como a pessoa marcou cada uma e o que já foi registrado.

    O que foi registrado não muda mais. Encerrado o cartão, a marca que não chegou à
    agenda sai: o histórico não pode mostrar como feito o que não foi.
    """

    sessions = (action.get("payload") or {}).get("sessions")
    outcomes = result.get("outcomes")
    if not isinstance(sessions, list) or not isinstance(outcomes, dict):
        return
    registered = result.get("registered")
    done = {str(item) for item in registered} if isinstance(registered, list) else set(outcomes)
    for item in sessions:
        if item.get("registered"):
            continue
        key = str(item.get("id"))
        value = outcomes.get(key)
        value = value if value in ("completed", "missed") else None
        if value and key in done:
            item["registered"] = True
        elif status != "proposed":
            value = None
        item["outcome"] = value


def update_action(*, user, organization, conversation_id, message_id, action_id: str, status: str, result: dict | None = None) -> dict | None:
    """Marca o que aconteceu com uma proposta. Só registra o desfecho para o
    histórico: a execução de verdade foi feita pela rota da tela."""

    # "proposed" só vale para guardar o andamento de um cartão de sessões ainda aberto.
    progress = status == "proposed" and isinstance(result, dict) and isinstance(result.get("outcomes"), dict)
    if status not in ACTION_STATES or (status == "proposed" and not progress):
        raise AssistantInputError("Situação inválida.")
    conversation = conversations_for(user=user, organization=organization).filter(pk=conversation_id).first()
    if conversation is None:
        return None
    message = conversation.messages.filter(pk=message_id, role=AssistantMessage.Role.ASSISTANT).first()
    if message is None:
        return None
    actions = _load_actions(message)
    target = next((item for item in actions if item.get("id") == action_id), None)
    if target is None:
        return None
    if progress and target.get("status") != "proposed":
        raise AssistantInputError("Essa proposta já foi encerrada.")
    target["status"] = status
    if isinstance(result, dict):
        target["result"] = {key: result[key] for key in ("id", "error") if key in result and isinstance(result[key], (int, str))}
        _store_outcomes(target, status, result)
    message.actions_data = json.dumps(actions)
    message.save(update_fields=["actions_data"])
    return {"id": action_id, "status": status}


def summarize(conversation: AssistantConversation) -> dict:
    return {
        "id": str(conversation.pk),
        "title": conversation.title or "Conversa sem título",
        "task": conversation.task,
        "created_at": conversation.created_at,
        "updated_at": conversation.updated_at,
    }


def list_conversations(*, user, organization, query: str = "") -> list[dict]:
    """Busca no título e nas mensagens. O conteúdo é criptografado no banco,
    então a busca roda aqui, limitada às conversas mais recentes da pessoa."""

    conversations = list(
        conversations_for(user=user, organization=organization)
        .prefetch_related("messages")
        .order_by("-updated_at")[:SEARCH_LIMIT]
    )
    needle = _fold(query.strip())
    results = []
    for conversation in conversations:
        messages = list(conversation.messages.all())
        if needle:
            haystack = _fold(conversation.title) + " " + " ".join(_fold(m.content) for m in messages)
            if needle not in haystack:
                continue
        last_reply = next((m.content for m in reversed(messages) if m.role == AssistantMessage.Role.ASSISTANT), "")
        results.append(
            {
                **summarize(conversation),
                "message_count": len(messages),
                # Prévia com marcadores [Pn] trocados por "paciente": a lista não
                # mostra nomes, só a conversa aberta.
                "preview": " ".join(detokenize(last_reply, conversation.patient_refs, {}).split())[:140],
                "title": detokenize(conversation.title, conversation.patient_refs, {}) or "Conversa sem título",
            }
        )
    return results


def conversation_detail(*, user, organization, membership, conversation_id) -> dict | None:
    conversation = (
        conversations_for(user=user, organization=organization).filter(pk=conversation_id).first()
    )
    if conversation is None:
        return None
    names = visible_patient_names(
        user=user, organization=organization, membership=membership, refs=conversation.patient_refs
    )
    refs = conversation.patient_refs
    return {
        **summarize(conversation),
        "title": detokenize(conversation.title, refs, names) or "Conversa sem título",
        "messages": [
            {
                "id": message.pk,
                "role": message.role,
                "content": detokenize(message.content, refs, names),
                "actions": public_actions(_load_actions(message), refs, names),
                "created_at": message.created_at,
            }
            for message in conversation.messages.all()
        ],
    }
