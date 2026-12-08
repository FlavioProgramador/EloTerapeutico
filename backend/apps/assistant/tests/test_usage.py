"""Painel de uso da Lia: registro sem conteúdo, recorte por papel, limite e custo."""

from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.assistant.models import AssistantUsage
from apps.assistant.services.providers import AssistantProviderError, complete
from apps.assistant.services.usage_report import rate_limit

from .test_conversations import CHAT, SETTINGS

pytestmark = pytest.mark.django_db

USAGE = "/api/v1/assistant/usage/"
STREAM = "/api/v1/assistant/chat/stream/"
PRICED = {**SETTINGS, "ASSISTANT_PRICE_INPUT_PER_MTOK": "0.50", "ASSISTANT_PRICE_OUTPUT_PER_MTOK": "1.50"}


def _reply(content="Resposta da Lia.", *, status=200, usage=None):
    response = MagicMock(spec=httpx.Response)
    response.status_code = status
    response.json.return_value = {
        "model": "modelo-teste",
        "choices": [{"message": {"content": content}}],
        "usage": usage if usage is not None else {"prompt_tokens": 1200, "completion_tokens": 300},
    }
    return response


def _client(clinic, role):
    client = APIClient()
    client.force_authenticate(clinic[role])
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    return client


def _ask(clinic, role="therapist", text="Como está minha agenda?"):
    return _client(clinic, role).post(CHAT, {"task": "livre", "message": text, "sources": []}, format="json")


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_each_call_is_recorded_without_content(post, clinic):
    post.return_value = _reply()

    assert _ask(clinic, text="Texto que não pode ir para o registro").status_code == 200

    row = AssistantUsage.objects.get()
    assert row.user == clinic["therapist"] and row.organization == clinic["organization"]
    assert (row.status, row.model, row.prompt_tokens, row.completion_tokens) == ("ok", "modelo-teste", 1200, 300)
    assert row.provider == "groq" and row.feature == "conversa"
    assert "Texto que não pode" not in str(row.__dict__)


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_failures_keep_a_short_reason(post, clinic):
    post.return_value = _reply(status=429)
    assert _ask(clinic).status_code == 429
    post.return_value = _reply(status=500)
    assert _ask(clinic).status_code == 502

    statuses = set(AssistantUsage.objects.values_list("status", "error"))
    assert statuses == {("rate_limited", "http_429"), ("failed", "http_500")}


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_nothing_is_recorded_outside_a_request(post):
    post.return_value = _reply()
    complete([{"role": "user", "content": "oi"}])
    assert AssistantUsage.objects.count() == 0


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_recording_failure_never_breaks_the_reply(post, clinic):
    post.return_value = _reply()
    with patch("apps.assistant.models.AssistantUsage.objects.create", side_effect=RuntimeError("banco fora")):
        assert _ask(clinic).status_code == 200


@override_settings(**{**SETTINGS, "ASSISTANT_STREAMING": False})
@patch("apps.assistant.services.providers.httpx.post")
def test_streamed_conversation_is_recorded(post, clinic):
    post.return_value = _reply()
    response = _client(clinic, "therapist").post(
        STREAM, {"task": "livre", "message": "Oi, Lia", "sources": []}, format="json"
    )
    b"".join(response.streaming_content)
    assert AssistantUsage.objects.filter(status="ok", user=clinic["therapist"]).count() == 1


@override_settings(**PRICED)
@patch("apps.assistant.services.providers.httpx.post")
def test_report_scope_limit_and_cost(post, clinic):
    post.return_value = _reply()
    _ask(clinic, "therapist")
    _ask(clinic, "therapist")
    _ask(clinic, "owner")
    post.return_value = _reply(status=500)
    _ask(clinic, "therapist")

    therapist = _client(clinic, "therapist").get(USAGE).data
    assert therapist["clinic"] is None
    assert therapist["mine"]["requests"] == 3 and therapist["mine"]["failures"] == 1
    assert therapist["limit"] == {"max": 30, "period": "hora", "used": 3}
    # 2 x (1200 x 0,50 + 300 x 1,50) / 1.000.000
    assert therapist["mine"]["cost"] == "0.0021"
    assert therapist["price"]["configured"] is True
    assert all("person" not in item for item in therapist["failures"])

    owner = _client(clinic, "owner").get(USAGE).data
    assert owner["mine"]["requests"] == 1
    assert owner["clinic"]["totals"]["requests"] == 4
    names = {item["name"]: item for item in owner["clinic"]["people"]}
    assert names[clinic["therapist"].full_name]["failures"] == 1
    assert owner["clinic"]["models"][0]["model"] == "modelo-teste"
    assert owner["failures"][0]["person"] == clinic["therapist"].full_name


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_without_price_there_is_no_cost(post, clinic):
    post.return_value = _reply(usage={})
    _ask(clinic)
    response = _client(clinic, "therapist").get(USAGE)
    assert response.status_code == 200, response.content
    data = response.data
    assert data["price"]["configured"] is False
    assert data["mine"]["cost"] is None
    assert data["mine"]["without_tokens"] == 1


def test_rate_limit_parsing():
    with override_settings(ASSISTANT_RATE_LIMIT="10/m"):
        assert rate_limit() == (10, "minuto", 60)
    with override_settings(ASSISTANT_RATE_LIMIT="qualquer"):
        assert rate_limit() == (30, "hora", 3600)


def test_provider_error_kind_defaults_empty():
    assert AssistantProviderError("x").kind == ""
