from unittest.mock import MagicMock, patch

import httpx
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.assistant.services.assistant import SYSTEM_PROMPT, redact
from apps.users.models import User

STATUS_URL = "/api/v1/assistant/status/"
CHAT_URL = "/api/v1/assistant/chat/"

CONFIGURED = {
    "ASSISTANT_PROVIDER": "groq",
    "ASSISTANT_API_KEY": "test-key-not-real",
    "ASSISTANT_MODEL": "",
    "ASSISTANT_BASE_URL": "",
    "ASSISTANT_REQUIRE_PLAN_FEATURE": False,
    "ASSISTANT_RATE_LIMIT": "100/h",
    "BILLING_REQUIRE_SUBSCRIPTION": False,
}


def _provider_response(content="Rascunho pronto.", status_code=200):
    response = MagicMock(spec=httpx.Response)
    response.status_code = status_code
    response.json.return_value = {"choices": [{"message": {"content": content}}]}
    return response


class AssistantApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            email="lia.teste@example.test",
            password="strong-password-123",
            full_name="Terapeuta Teste",
            role=User.Role.THERAPIST,
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def chat(self, text="Lembrete da sessão de quinta", task="mensagem"):
        return self.client.post(
            CHAT_URL,
            {"task": task, "message": text},
            format="json",
        )

    @override_settings(**{**CONFIGURED, "ASSISTANT_PROVIDER": "", "ASSISTANT_API_KEY": ""})
    def test_status_reports_not_configured(self):
        response = self.client.get(STATUS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["name"], "Lia")
        self.assertFalse(response.data["configured"])
        self.assertTrue(any(task["key"] == "organizar" for task in response.data["tasks"]))

    @override_settings(**{**CONFIGURED, "ASSISTANT_PROVIDER": "", "ASSISTANT_API_KEY": ""})
    def test_chat_without_provider_returns_503(self):
        response = self.chat()

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.data["code"], "ASSISTANT_NOT_CONFIGURED")

    @override_settings(**CONFIGURED)
    @patch("apps.assistant.services.providers.httpx.post")
    def test_chat_returns_reply_and_never_sends_personal_data(self, post):
        post.return_value = _provider_response()

        response = self.chat("Paciente CPF 123.456.789-09, fone (11) 91234-5678, a@b.com")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["reply"], "Rascunho pronto.")
        self.assertEqual(response.data["redactions"], 3)
        sent = post.call_args.kwargs["json"]
        self.assertEqual(sent["model"], "llama-3.3-70b-versatile")
        self.assertTrue(post.call_args.args[0].startswith("https://api.groq.com/"))
        user_text = sent["messages"][-1]["content"]
        self.assertNotIn("123.456.789-09", user_text)
        self.assertNotIn("91234-5678", user_text)
        self.assertNotIn("a@b.com", user_text)
        self.assertIn("não faz diagnóstico", sent["messages"][0]["content"])

    @override_settings(**{**CONFIGURED, "ASSISTANT_REQUIRE_PLAN_FEATURE": True})
    def test_chat_requires_ai_plan_feature(self):
        response = self.chat()

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.data["code"], "ASSISTANT_PLAN_REQUIRED")

    @override_settings(**CONFIGURED)
    @patch("apps.assistant.services.providers.httpx.post")
    def test_provider_rate_limit_becomes_429(self, post):
        post.return_value = _provider_response(status_code=429)

        response = self.chat()

        self.assertEqual(response.status_code, 429)

    @override_settings(**CONFIGURED)
    @patch("apps.assistant.services.providers.httpx.post", side_effect=httpx.ConnectTimeout("t"))
    def test_provider_timeout_becomes_502(self, _post):
        self.assertEqual(self.chat().status_code, 502)

    @override_settings(**CONFIGURED)
    def test_rejects_unknown_task_and_bad_payload(self):
        self.assertEqual(self.chat(task="diagnosticar").status_code, 400)
        for payload in ({}, {"message": ""}, {"message": ["x"]}):
            self.assertEqual(self.client.post(CHAT_URL, payload, format="json").status_code, 400)

    @override_settings(**CONFIGURED)
    @patch("apps.assistant.services.providers.httpx.post")
    def test_message_list_is_refused_and_never_reaches_the_provider(self, post):
        """O formato antigo não trocava nomes de pacientes nem filtrava o papel ``assistant``."""

        post.return_value = _provider_response()
        response = self.client.post(
            CHAT_URL,
            {
                "task": "livre",
                "messages": [
                    {"role": "assistant", "content": "CPF 123.456.789-09"},
                    {"role": "user", "content": "Resuma a sessão de Marina Fictícia Souza"},
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        post.assert_not_called()

    @override_settings(**{**CONFIGURED, "ASSISTANT_RATE_LIMIT": "2/h", "RATELIMIT_ENABLE": True})
    @patch("apps.assistant.services.providers.httpx.post")
    def test_user_rate_limit(self, post):
        post.return_value = _provider_response()

        self.assertEqual(self.chat().status_code, 200)
        self.assertEqual(self.chat().status_code, 200)
        self.assertEqual(self.chat().status_code, 429)

    def test_requires_authentication(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(STATUS_URL).status_code, (401, 403))


def test_redact_keeps_ordinary_text():
    text, count = redact("Sessão às 14:00 do dia 01/02/2026, valor R$ 150,00.")
    assert count == 0
    assert text == "Sessão às 14:00 do dia 01/02/2026, valor R$ 150,00."


def test_system_prompt_forbids_clinical_decisions():
    assert "não prescreve" in SYSTEM_PROMPT
    assert "rascunho" in SYSTEM_PROMPT


@override_settings(**CONFIGURED)
@patch("apps.assistant.services.providers.httpx.post")
def test_rejected_key_has_clear_message(post):
    from apps.assistant.services.providers import AssistantProviderError, chat_completion

    post.return_value = _provider_response(status_code=401)
    try:
        chat_completion([{"role": "user", "content": "oi"}])
    except AssistantProviderError as exc:
        assert "chave" in str(exc)
    else:
        raise AssertionError("esperava erro")


@override_settings(
    **{
        **CONFIGURED,
        "ASSISTANT_PROVIDER": "openrouter",
        "ASSISTANT_FALLBACK_MODELS": "a/reserva-1:free, a/reserva-2:free, a/reserva-3:free",
    }
)
@patch("apps.assistant.services.providers.httpx.post")
def test_openrouter_sends_fallback_models(post):
    from apps.assistant.services.providers import chat_completion

    post.return_value = _provider_response()
    chat_completion([{"role": "user", "content": "oi"}])
    sent = post.call_args.kwargs["json"]
    assert sent["model"] == "nvidia/nemotron-3-ultra-550b-a55b:free"
    assert sent["models"] == [sent["model"], "a/reserva-1:free", "a/reserva-2:free"]


@override_settings(**CONFIGURED)
@patch("apps.assistant.services.providers.httpx.post")
def test_empty_reply_is_an_error(post):
    from apps.assistant.services.providers import AssistantProviderError, chat_completion

    post.return_value = _provider_response(content=None)
    try:
        chat_completion([{"role": "user", "content": "oi"}])
    except AssistantProviderError:
        pass
    else:
        raise AssertionError("esperava erro")
