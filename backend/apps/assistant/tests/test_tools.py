"""Ferramentas, ações com confirmação, resposta em pedaços e resumo do dia."""

import json
from contextlib import contextmanager
from datetime import timedelta
from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.assistant.models import AssistantMessage
from apps.assistant.services.context import PatientTokens
from apps.assistant.services.conversations import tokenize_names
from apps.assistant.services.help import search_help
from apps.assistant.services.tools import ToolContext, tools_for
from apps.scheduling.models import Appointment

from .test_conversations import CHAT, SETTINGS

pytestmark = pytest.mark.django_db

STREAM = "/api/v1/assistant/chat/stream/"
BRIEFING = "/api/v1/assistant/briefing/"
ALL_SOURCES = ["agenda", "financeiro", "pacientes", "relatorios", "documentos", "comunicacoes", "formularios"]


def _message(content="", tool_calls=None):
    response = MagicMock(spec=httpx.Response)
    response.status_code = 200
    message = {"content": content}
    if tool_calls:
        message["tool_calls"] = [
            {"id": f"call_{i}", "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}
            for i, (name, args) in enumerate(tool_calls)
        ]
    response.json.return_value = {"choices": [{"message": message}]}
    return response


def _error(status):
    response = MagicMock(spec=httpx.Response)
    response.status_code = status
    return response


def _client(user, organization):
    client = APIClient()
    client.force_authenticate(user)
    client.credentials(HTTP_X_ORGANIZATION_ID=str(organization.pk))
    return client


def _sent(post, call_index):
    return post.call_args_list[call_index].kwargs["json"]


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_lia_looks_up_data_on_demand_without_leaking_names(post, clinic):
    patient = clinic["patient"]
    replies = iter(
        [
            _message(tool_calls=[("buscar_paciente", {"nome": "Zeta"})]),
            _message(tool_calls=[("historico_paciente", {"paciente": "P1"})]),
            _message("[P1] tem uma sessão amanhã e R$ 150,00 em aberto."),
        ]
    )
    sent: list[dict] = []

    def record(*args, **kwargs):
        # A lista de mensagens cresce entre as rodadas: guarda uma cópia de cada envio.
        sent.append(json.loads(json.dumps(kwargs["json"])))
        return next(replies)

    post.side_effect = record
    response = _client(clinic["therapist"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "Como está a Paciente Ficticia Zeta?", "sources": ALL_SOURCES}, format="json"
    )
    assert response.status_code == 200, response.content
    assert response.data["reply"].startswith(patient.full_name)
    # O nome digitado virou marcador antes de sair, e nenhuma rodada levou o nome.
    assert all(patient.full_name not in json.dumps(item, ensure_ascii=False) for item in sent)
    assert sent[0]["messages"][-1]["content"] == "Como está a [P1]?"
    assert {tool["function"]["name"] for tool in sent[0]["tools"]} >= {"buscar_paciente", "propor_agendamento"}
    tool_answer = sent[2]["messages"][-1]
    assert tool_answer["role"] == "tool" and "[P1]" in tool_answer["content"] and "Em aberto" in tool_answer["content"]


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_actions_are_only_proposed_and_need_confirmation(post, clinic):
    when = (timezone.localdate() + timedelta(days=3)).isoformat()
    post.side_effect = [
        _message(tool_calls=[("propor_agendamento", {"paciente": "P1", "data": when, "hora": "14:00"})]),
        _message("Preparei o agendamento. Confirme no cartão."),
    ]
    before = Appointment.objects.count()
    client = _client(clinic["therapist"], clinic["organization"])
    response = client.post(
        CHAT,
        {"task": "livre", "message": "Marque a Paciente Ficticia Zeta quinta às 14h", "sources": ALL_SOURCES},
        format="json",
    )
    assert response.status_code == 200, response.content
    assert Appointment.objects.count() == before  # nada foi marcado
    [action] = response.data["actions"]
    assert action["kind"] == "agendar" and action["status"] == "proposed"
    assert action["payload"]["patient"] == clinic["patient"].pk
    assert action["payload"]["start_time"].startswith(when)
    assert any(clinic["patient"].full_name in line for line in action["summary"])

    url = (
        f"/api/v1/assistant/conversations/{response.data['conversation']['id']}/messages/"
        f"{response.data['message_id']}/actions/{action['id']}/"
    )
    assert client.post(url, {"status": "done", "result": {"id": 99}}, format="json").status_code == 200
    stored = AssistantMessage.objects.get(pk=response.data["message_id"])
    assert json.loads(stored.actions_data)[0]["status"] == "done"
    # Outra pessoa não mexe na proposta.
    assert _client(clinic["owner"], clinic["organization"]).post(url, {"status": "dismissed"}, format="json").status_code == 404


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_reception_gets_no_finance_tools(post, clinic):
    from apps.assistant.services.tools import ToolContext, tools_for
    from apps.organizations.models import OrganizationMembership

    response = _client(clinic["reception"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "oi", "sources": ALL_SOURCES}, format="json"
    )
    assert response.status_code == 403
    post.assert_not_called()
    membership = OrganizationMembership.objects.get(user=clinic["reception"], organization=clinic["organization"])
    context = ToolContext(clinic["reception"], clinic["organization"], membership, PatientTokens(), set(ALL_SOURCES))
    names = {tool.name for tool in tools_for(context)}
    assert "resumo_financeiro" not in names and "propor_cobranca" not in names
    assert "listar_sessoes" in names


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_disabled_source_removes_its_tools(post, clinic):
    post.return_value = _message("Ok.")
    _client(clinic["owner"], clinic["organization"]).post(CHAT, {"task": "livre", "message": "oi", "sources": ["pacientes"]}, format="json")
    names = {tool["function"]["name"] for tool in _sent(post, 0)["tools"]}
    assert "listar_sessoes" not in names and "resumo_financeiro" not in names
    assert "buscar_paciente" in names and "ajuda_sistema" in names


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_model_without_tools_falls_back_to_summary(post, clinic):
    post.side_effect = [_error(404), _message("Resposta só com o resumo.")]
    response = _client(clinic["therapist"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "Como está a agenda?", "sources": ALL_SOURCES}, format="json"
    )
    assert response.status_code == 200, response.content
    assert response.data["reply"] == "Resposta só com o resumo."
    assert "tools" in _sent(post, 0) and "tools" not in _sent(post, 1)


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_tool_errors_go_back_to_the_model(post, clinic):
    post.side_effect = [
        _message(tool_calls=[("propor_remarcacao", {"sessao_id": 999999, "data": "2030-01-01", "hora": "10:00"})]),
        _message("Não achei essa sessão."),
    ]
    response = _client(clinic["therapist"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "remarque", "sources": ALL_SOURCES}, format="json"
    )
    assert response.status_code == 200
    assert "não encontrada" in _sent(post, 1)["messages"][-1]["content"]
    assert response.data["actions"] == []


def _sse_lines(chunks):
    response = MagicMock()
    response.status_code = 200
    response.iter_lines.return_value = [
        *(f"data: {json.dumps({'choices': [{'delta': {'content': chunk}}]})}" for chunk in chunks),
        "data: [DONE]",
    ]

    @contextmanager
    def fake_stream(*args, **kwargs):
        yield response

    return fake_stream


@override_settings(**SETTINGS, ASSISTANT_STREAMING=True)
def test_stream_sends_pieces_and_saves_conversation(clinic):
    with patch("apps.assistant.services.providers.httpx.stream", side_effect=_sse_lines(["Olá, ", "[P1]", " tudo certo."])):
        response = _client(clinic["therapist"], clinic["organization"]).post(
            STREAM,
            {"task": "livre", "message": "Fale da Paciente Ficticia Zeta", "sources": ALL_SOURCES},
            format="json",
            # Igual à tela: sem JSON no Accept o DRF responderia 406.
            HTTP_ACCEPT="text/event-stream, application/json",
        )
        body = b"".join(response.streaming_content).decode()
    assert response["Content-Type"].startswith("text/event-stream")
    events = [json.loads(line[6:]) for line in body.splitlines() if line.startswith("data: ")]
    kinds = [event["type"] for event in events]
    assert kinds[0] == "names" and kinds.count("delta") == 3 and kinds[-1] == "done"
    assert events[0]["names"] == {"P1": clinic["patient"].full_name}
    assert events[-1]["reply"] == f"Olá, {clinic['patient'].full_name} tudo certo."
    assert AssistantMessage.objects.filter(role="assistant").count() == 1


@override_settings(**SETTINGS)
def test_stream_rejects_bad_input_before_streaming(clinic):
    response = _client(clinic["therapist"], clinic["organization"]).post(STREAM, {"task": "inexistente", "message": "oi"}, format="json")
    assert response.status_code == 400


@override_settings(**SETTINGS)
def test_briefing_respects_role(clinic):
    owner = _client(clinic["owner"], clinic["organization"]).get(BRIEFING)
    assert owner.status_code == 200
    keys = {alert["key"] for alert in owner.data["alerts"]}
    assert "overdue" in keys  # cobrança vencida do fixture
    assert _client(clinic["reception"], clinic["organization"]).get(BRIEFING).status_code == 403
    from apps.assistant.services.briefing import build_briefing
    from apps.organizations.models import OrganizationMembership

    membership = OrganizationMembership.objects.get(user=clinic["reception"], organization=clinic["organization"])
    data = build_briefing(user=clinic["reception"], organization=clinic["organization"], membership=membership)
    assert "overdue" not in {alert["key"] for alert in data["alerts"]}


def test_names_typed_by_the_therapist_become_tokens(clinic):
    from apps.organizations.models import OrganizationMembership

    membership = OrganizationMembership.objects.get(user=clinic["therapist"])
    tokens = PatientTokens()
    text, count = tokenize_names(
        "Remarque a paciente ficticia zeta e avise a Zeta. A palavra paciente fica.",
        user=clinic["therapist"],
        organization=clinic["organization"],
        membership=membership,
        tokens=tokens,
    )
    assert count == 1
    assert text == "Remarque a [P1] e avise a Zeta. A palavra paciente fica."
    text, _ = tokenize_names(
        "Avise a Paciente.", user=clinic["therapist"], organization=clinic["organization"], membership=membership, tokens=tokens
    )
    # "Paciente" é o primeiro nome único do único paciente ativo e veio com maiúscula.
    assert text == "Avise a [P1]."


def test_tools_for_reception_skip_finances(clinic):
    from apps.organizations.models import OrganizationMembership

    membership = OrganizationMembership.objects.get(user=clinic["reception"], organization=clinic["organization"])
    ctx = ToolContext(
        user=clinic["reception"],
        organization=clinic["organization"],
        membership=membership,
        tokens=PatientTokens(),
        sources=set(ALL_SOURCES),
    )
    names = {tool.name for tool in tools_for(ctx)}
    assert "propor_cobranca" not in names and "listar_cobrancas" not in names
    assert "propor_agendamento" in names


def test_help_finds_topics_and_admits_gaps():
    assert "Bloquear horário" in search_help("como faço para bloquear minhas férias?")
    assert "Não achei" in search_help("xyz qualquer coisa")


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_empty_reply_after_lookup_is_retried_without_tools(post, clinic):
    post.side_effect = [
        _message(tool_calls=[("listar_cobrancas", {"situacao": "vencidas"})]),
        _message(""),
        _message("Nenhuma cobrança vencida."),
    ]

    response = _client(clinic["owner"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "Quem está com pagamento vencido?", "sources": ALL_SOURCES}, format="json"
    )

    assert response.status_code == 200, response.data
    assert response.data["reply"] == "Nenhuma cobrança vencida."
    retry = _sent(post, 2)
    assert "tools" not in retry
    # O que já foi consultado segue junto na nova tentativa.
    assert any(message["role"] == "tool" for message in retry["messages"])


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_two_empty_replies_end_with_an_error(post, clinic):
    post.return_value = _message("")

    response = _client(clinic["owner"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "Oi", "sources": ALL_SOURCES}, format="json"
    )

    assert response.status_code == 502
    assert post.call_count == 2


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_last_round_tells_the_model_to_answer(post, clinic):
    lookup = _message(tool_calls=[("listar_cobrancas", {"situacao": "vencidas"})])
    post.side_effect = [lookup, lookup, lookup, lookup, _message("Pronto.")]

    response = _client(clinic["owner"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "Quem está com pagamento vencido?", "sources": ALL_SOURCES}, format="json"
    )

    assert response.data["reply"] == "Pronto."
    last = _sent(post, 4)
    assert "tools" not in last
    assert last["messages"][-1]["role"] == "user"
    assert "responda agora" in last["messages"][-1]["content"].lower()


@override_settings(**SETTINGS, ASSISTANT_MAX_TOKENS=5000)
@patch("apps.assistant.services.providers.httpx.post")
def test_reply_limit_comes_from_settings(post, clinic):
    post.return_value = _message("Oi!")

    _client(clinic["owner"], clinic["organization"]).post(CHAT, {"task": "livre", "message": "Oi", "sources": []}, format="json")

    assert _sent(post, 0)["max_tokens"] == 5000


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_empty_reply_is_retried_when_the_model_has_no_tools(post, clinic):
    post.side_effect = [_error(404), _message(""), _message("Oi!")]

    response = _client(clinic["owner"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "Oi", "sources": ALL_SOURCES}, format="json"
    )

    assert response.status_code == 200, response.data
    assert response.data["reply"] == "Oi!"
