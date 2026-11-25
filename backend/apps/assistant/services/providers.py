"""Cliente único para APIs de chat compatíveis com a da OpenAI.

Groq, Google Gemini e OpenRouter expõem ``/chat/completions`` no mesmo formato,
então trocar de provedor é só trocar variáveis de ambiente. A chave e o
conteúdo das mensagens nunca vão para logs.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass

import httpx
from django.conf import settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class ProviderPreset:
    label: str
    base_url: str
    default_model: str


PRESETS: dict[str, ProviderPreset] = {
    # Plano gratuito sem cartão; a Groq informa que não treina modelos com os dados da API.
    "groq": ProviderPreset("Groq", "https://api.groq.com/openai/v1", "llama-3.3-70b-versatile"),
    # Plano gratuito do Google AI Studio (o Google pode usar os dados do plano gratuito).
    "gemini": ProviderPreset(
        "Google Gemini",
        "https://generativelanguage.googleapis.com/v1beta/openai",
        "gemini-2.5-flash",
    ),
    # Modelos com sufixo ":free" no OpenRouter.
    "openrouter": ProviderPreset(
        "OpenRouter",
        "https://openrouter.ai/api/v1",
        "nvidia/nemotron-3-ultra-550b-a55b:free",
    ),
}


class AssistantUnavailable(RuntimeError):
    """A Lia não está configurada neste ambiente."""


class AssistantProviderError(RuntimeError):
    """O provedor recusou ou não respondeu a tempo."""

    def __init__(self, message: str, *, rate_limited: bool = False):
        super().__init__(message)
        self.rate_limited = rate_limited


@dataclass(frozen=True)
class ProviderConfig:
    provider: str
    label: str
    base_url: str
    model: str
    api_key: str
    fallback_models: tuple[str, ...] = ()


def provider_config() -> ProviderConfig | None:
    provider = (getattr(settings, "ASSISTANT_PROVIDER", "") or "").strip().lower()
    api_key = (getattr(settings, "ASSISTANT_API_KEY", "") or "").strip()
    if not provider or not api_key:
        return None
    preset = PRESETS.get(provider)
    base_url = (getattr(settings, "ASSISTANT_BASE_URL", "") or "").strip() or (
        preset.base_url if preset else ""
    )
    model = (getattr(settings, "ASSISTANT_MODEL", "") or "").strip() or (
        preset.default_model if preset else ""
    )
    if not base_url or not model:
        return None
    return ProviderConfig(
        provider=provider,
        label=preset.label if preset else provider.title(),
        base_url=base_url.rstrip("/"),
        model=model,
        api_key=api_key,
        fallback_models=tuple(
            item.strip()
            for item in (getattr(settings, "ASSISTANT_FALLBACK_MODELS", "") or "").split(",")
            if item.strip() and item.strip() != model
        ),
    )


def _payload(config: ProviderConfig, messages, temperature: float) -> dict:
    payload = {
        "model": config.model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": 1400,
    }
    # A OpenRouter tenta os modelos da lista em ordem quando o principal está
    # congestionado, o que é comum nos modelos gratuitos.
    if config.provider == "openrouter" and config.fallback_models:
        payload["models"] = [config.model, *config.fallback_models[:2]]
    return payload


def chat_completion(messages: list[dict[str, str]], *, temperature: float = 0.4) -> str:
    config = provider_config()
    if config is None:
        raise AssistantUnavailable("A Lia ainda não foi ativada neste ambiente.")

    started = time.monotonic()
    try:
        response = httpx.post(
            f"{config.base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {config.api_key}",
                "Content-Type": "application/json",
            },
            json=_payload(config, messages, temperature),
            timeout=getattr(settings, "ASSISTANT_TIMEOUT_SECONDS", 40),
        )
    except httpx.HTTPError as exc:
        logger.warning(
            "assistant_provider_unreachable",
            extra={"provider": config.provider, "error_type": exc.__class__.__name__},
        )
        raise AssistantProviderError("O serviço de IA não respondeu. Tente de novo.") from exc

    elapsed_ms = int((time.monotonic() - started) * 1000)
    if response.status_code == 429:
        logger.info("assistant_provider_rate_limited", extra={"provider": config.provider})
        raise AssistantProviderError(
            "O limite gratuito do serviço de IA foi atingido. Tente em alguns minutos.",
            rate_limited=True,
        )
    if response.status_code >= 400:
        logger.warning(
            "assistant_provider_error",
            extra={"provider": config.provider, "status": response.status_code},
        )
        if response.status_code in (401, 403):
            raise AssistantProviderError(
                "O serviço de IA recusou a chave configurada. Quem administra o sistema "
                "precisa conferir a conta no provedor."
            )
        if response.status_code == 404:
            raise AssistantProviderError(
                "O modelo de IA configurado não está disponível. Quem administra o "
                "sistema precisa escolher outro modelo."
            )
        raise AssistantProviderError("O serviço de IA recusou o pedido. Tente de novo.")

    try:
        content = response.json()["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AssistantProviderError("O serviço de IA devolveu uma resposta inválida.") from exc

    if not str(content or "").strip():
        raise AssistantProviderError("O serviço de IA devolveu uma resposta vazia. Tente de novo.")

    logger.info(
        "assistant_reply",
        extra={"provider": config.provider, "elapsed_ms": elapsed_ms},
    )
    return str(content or "").strip()
