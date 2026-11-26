"""Conversas salvas da Lia: criar, continuar, listar, buscar e apagar."""

from __future__ import annotations

import unicodedata

from django.db import transaction

from apps.assistant.models import AssistantConversation, AssistantMessage

from .assistant import (
    MAX_MESSAGE_CHARS,
    SYSTEM_PROMPT,
    TASKS,
    AssistantInputError,
    redact,
)
from .context import PatientTokens, build_context, detokenize, visible_patient_names
from .providers import chat_completion

HISTORY_MESSAGES = 12
SEARCH_LIMIT = 300

DATA_RULES = (
    "Dados do consultório: abaixo há um resumo real, só para responder a este "
    "terapeuta. Pacientes aparecem como [P1], [P2]... Ao citar um paciente, use "
    "exatamente o marcador, sem inventar nomes. Use só os números informados; se "
    "algo não estiver no resumo, diga que não tem essa informação. Não há dados "
    "clínicos aqui (prontuário, evoluções, respostas de formulários, texto de "
    "documentos e mensagens ficam de fora) e você não deve pedir nem comentar "
    "esses conteúdos."
)


def conversations_for(*, user, organization):
    return AssistantConversation.objects.filter(owner=user, organization=organization)


def _fold(text: str) -> str:
    """Minúsculas e sem acento, para a busca."""

    normalized = unicodedata.normalize("NFKD", text or "")
    return "".join(char for char in normalized if not unicodedata.combining(char)).lower()


def _title_from(text: str) -> str:
    line = " ".join(text.split())
    return (line[:72] + "…") if len(line) > 72 else line


def send_message(
    *,
    user,
    organization,
    membership,
    task_key: str,
    message: str,
    conversation_id=None,
    sources=None,
) -> dict:
    task = TASKS.get(task_key or "livre")
    if task is None:
        raise AssistantInputError("Escolha uma das tarefas da Lia.")
    text = (message or "").strip()[:MAX_MESSAGE_CHARS]
    if not text:
        raise AssistantInputError("Escreva o que você precisa.")
    text, redactions = redact(text)

    if conversation_id:
        conversation = conversations_for(user=user, organization=organization).filter(pk=conversation_id).first()
        if conversation is None:
            raise AssistantInputError("Conversa não encontrada.")
    else:
        conversation = AssistantConversation(
            owner=user,
            organization=organization,
            task=task.key,
            title=_title_from(text),
        )

    tokens = PatientTokens(refs=dict(conversation.patient_refs or {}))
    context, used = build_context(
        user=user,
        organization=organization,
        membership=membership,
        sources=sources,
        tokens=tokens,
    )
    system = f"{SYSTEM_PROMPT}\n\nTarefa atual: {task.instruction}"
    if context:
        system = f"{system}\n\n{DATA_RULES}\n\n{context}"

    history = []
    if conversation.pk and not conversation._state.adding:
        previous = list(conversation.messages.order_by("-created_at", "-id")[:HISTORY_MESSAGES])
        history = [{"role": item.role, "content": item.content} for item in reversed(previous)]

    reply = chat_completion([{"role": "system", "content": system}, *history, {"role": "user", "content": text}])

    with transaction.atomic():
        conversation.patient_refs = tokens.refs
        conversation.task = task.key
        conversation.save()
        AssistantMessage.objects.create(conversation=conversation, role=AssistantMessage.Role.USER, content=text)
        AssistantMessage.objects.create(conversation=conversation, role=AssistantMessage.Role.ASSISTANT, content=reply)

    names = visible_patient_names(user=user, organization=organization, membership=membership, refs=tokens.refs)
    return {
        "conversation": summarize(conversation),
        "reply": detokenize(reply, tokens.refs, names),
        "redactions": redactions,
        "task": task.key,
        "sources": used,
    }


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
    return {
        **summarize(conversation),
        "messages": [
            {
                "role": message.role,
                "content": detokenize(message.content, conversation.patient_refs, names),
                "created_at": message.created_at,
            }
            for message in conversation.messages.all()
        ],
    }
