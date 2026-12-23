"""Cliente único para APIs de chat compatíveis com a da OpenAI.

Groq, Google Gemini e OpenRouter expõem ``/chat/completions`` no mesmo formato,
então trocar de provedor é só trocar variáveis de ambiente. A chave e o
conteúdo das mensagens nunca vão para logs.

Três formas de chamar:
- ``chat_completion``: texto pronto (formato antigo, sem ferramentas);
- ``complete``: resposta inteira, com chamadas de ferramenta;
- ``stream``: a resposta chega em pedaços (Server-Sent Events do provedor).
"""

from __future__ import annotations

import json
import logging
import time
from collections.abc import Iterator
from dataclasses import dataclass, field

import httpx
from django.conf import settings

from apps.core.public_errors import PublicError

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


class AssistantUnavailable(PublicError, RuntimeError):
    """A Lia não está configurada neste ambiente."""


class AssistantProviderError(PublicError, RuntimeError):
    """O provedor recusou ou não respondeu a tempo."""

    def __init__(self, message: str, *, rate_limited: bool = False, kind: str = ""):
        super().__init__(message)
        self.rate_limited = rate_limited
        # Motivo curto para o painel de uso (nunca texto do provedor).
        self.kind = kind


class EmptyReply(AssistantProviderError):
    """O modelo terminou sem texto nem chamada de ferramenta."""

    def __init__(self):
        super().__init__("O serviço de IA devolveu uma resposta vazia. Tente de novo.", kind="resposta_vazia")


class ToolsUnsupported(AssistantProviderError):
    """O modelo configurado não aceita ferramentas; quem chama tenta sem elas."""


@dataclass(frozen=True)
class ProviderConfig:
    provider: str
    label: str
    base_url: str
    model: str
    api_key: str
    fallback_models: tuple[str, ...] = ()


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: str = ""

    def parsed_arguments(self) -> dict:
        try:
            value = json.loads(self.arguments or "{}")
        except ValueError:
            return {}
        return value if isinstance(value, dict) else {}


@dataclass
class Completion:
    content: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)
    # O que o provedor informa (tokens e modelo que respondeu), para o painel de uso.
    usage: dict = field(default_factory=dict)
    model: str = ""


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


def _require_config() -> ProviderConfig:
    config = provider_config()
    if config is None:
        raise AssistantUnavailable("A Lia ainda não foi ativada neste ambiente.")
    return config


def _payload(
    config: ProviderConfig,
    messages,
    temperature: float,
    *,
    tools: list[dict] | None = None,
    stream: bool = False,
) -> dict:
    payload: dict = {
        "model": config.model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": int(getattr(settings, "ASSISTANT_MAX_TOKENS", 4000)),
    }
    # A OpenRouter tenta os modelos da lista em ordem quando o principal está
    # congestionado, o que é comum nos modelos gratuitos.
    if config.provider == "openrouter" and config.fallback_models:
        payload["models"] = [config.model, *config.fallback_models[:2]]
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
        if config.provider == "openrouter":
            # Só provedores que aceitam ferramentas; sem isso a OpenRouter
            # pode ignorar a lista em silêncio.
            payload["provider"] = {"require_parameters": True}
    if stream:
        payload["stream"] = True
        if config.provider == "groq":
            # Tokens no último pedaço; a OpenRouter já manda sem pedir.
            payload["stream_options"] = {"include_usage": True}
    return payload


def _headers(config: ProviderConfig) -> dict:
    return {
        "Authorization": f"Bearer {config.api_key}",
        "Content-Type": "application/json",
    }


def _raise_for_status(config: ProviderConfig, status_code: int, *, with_tools: bool) -> None:
    if status_code < 400:
        return
    if status_code == 429:
        logger.info("assistant_provider_rate_limited", extra={"provider": config.provider})
        raise AssistantProviderError(
            "O limite gratuito do serviço de IA foi atingido. Tente em alguns minutos.",
            rate_limited=True,
            kind="http_429",
        )
    logger.warning(
        "assistant_provider_error",
        extra={"provider": config.provider, "status": status_code, "with_tools": with_tools},
    )
    if with_tools and status_code in (400, 404, 422):
        # Modelo sem suporte a ferramentas ("No endpoints found that support tool use").
        raise ToolsUnsupported("O modelo configurado não aceita ferramentas.", kind="sem_ferramentas")
    if status_code in (401, 403):
        raise AssistantProviderError(
            "O serviço de IA recusou a chave configurada. Quem administra o sistema "
            "precisa conferir a conta no provedor.",
            kind=f"http_{status_code}",
        )
    if status_code == 404:
        raise AssistantProviderError(
            "O modelo de IA configurado não está disponível. Quem administra o "
            "sistema precisa escolher outro modelo.",
            kind="http_404",
        )
    raise AssistantProviderError("O serviço de IA recusou o pedido. Tente de novo.", kind=f"http_{status_code}")


def _timeout() -> float:
    return float(getattr(settings, "ASSISTANT_TIMEOUT_SECONDS", 40))


def _tool_calls_from(message: dict) -> list[ToolCall]:
    calls = []
    for index, raw in enumerate(message.get("tool_calls") or []):
        function = (raw or {}).get("function") or {}
        name = str(function.get("name") or "")
        if not name:
            continue
        arguments = function.get("arguments") or ""
        if not isinstance(arguments, str):
            arguments = json.dumps(arguments)
        calls.append(ToolCall(id=str(raw.get("id") or f"call_{index}"), name=name, arguments=arguments))
    return calls


def _elapsed(started: float) -> int:
    return int((time.monotonic() - started) * 1000)


def _record_ok(config: ProviderConfig, started: float, result: Completion) -> None:
    from .usage import record

    record(
        provider=config.provider,
        model=result.model or config.model,
        status="ok",
        elapsed_ms=_elapsed(started),
        usage=result.usage,
    )


def _record_failure(config: ProviderConfig, started: float, exc: AssistantProviderError) -> None:
    from .usage import record

    record(
        provider=config.provider,
        model=config.model,
        status="rate_limited" if exc.rate_limited else "failed",
        elapsed_ms=_elapsed(started),
        error=getattr(exc, "kind", "") or exc.__class__.__name__,
    )


def complete(
    messages: list[dict],
    *,
    tools: list[dict] | None = None,
    temperature: float = 0.4,
) -> Completion:
    """Uma rodada completa: texto e, se houver, chamadas de ferramenta."""

    config = _require_config()
    started = time.monotonic()
    try:
        result = _complete(config, messages, tools=tools, temperature=temperature, started=started)
    except AssistantProviderError as exc:
        _record_failure(config, started, exc)
        raise
    _record_ok(config, started, result)
    return result


def _complete(
    config: ProviderConfig,
    messages: list[dict],
    *,
    tools: list[dict] | None,
    temperature: float,
    started: float,
) -> Completion:
    try:
        response = httpx.post(
            f"{config.base_url}/chat/completions",
            headers=_headers(config),
            json=_payload(config, messages, temperature, tools=tools),
            timeout=_timeout(),
        )
    except httpx.HTTPError as exc:
        logger.warning(
            "assistant_provider_unreachable",
            extra={"provider": config.provider, "error_type": exc.__class__.__name__},
        )
        raise AssistantProviderError("O serviço de IA não respondeu. Tente de novo.", kind="sem_resposta") from exc
    _raise_for_status(config, response.status_code, with_tools=bool(tools))
    try:
        data = response.json()
        message = data["choices"][0]["message"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AssistantProviderError("O serviço de IA devolveu uma resposta inválida.", kind="resposta_invalida") from exc
    result = Completion(
        content=str((message or {}).get("content") or "").strip(),
        tool_calls=_tool_calls_from(message or {}) if tools else [],
        usage=data.get("usage") if isinstance(data.get("usage"), dict) else {},
        model=str(data.get("model") or ""),
    )
    if not result.content and not result.tool_calls:
        raise EmptyReply()
    logger.info(
        "assistant_reply",
        extra={
            "provider": config.provider,
            "elapsed_ms": int((time.monotonic() - started) * 1000),
            "tool_calls": len(result.tool_calls),
        },
    )
    return result


def stream(
    messages: list[dict],
    *,
    tools: list[dict] | None = None,
    temperature: float = 0.4,
) -> Iterator[tuple[str, object]]:
    """Rodada em pedaços. Gera ``("delta", texto)`` enquanto chega e termina
    com ``("done", Completion)``."""

    config = _require_config()
    started = time.monotonic()
    try:
        for kind, value in _stream(config, messages, tools=tools, temperature=temperature, started=started):
            if kind == "done" and isinstance(value, Completion):
                _record_ok(config, started, value)
            yield kind, value
    except AssistantProviderError as exc:
        _record_failure(config, started, exc)
        raise


def _stream(
    config: ProviderConfig,
    messages: list[dict],
    *,
    tools: list[dict] | None,
    temperature: float,
    started: float,
) -> Iterator[tuple[str, object]]:
    content: list[str] = []
    usage: dict = {}
    model = ""
    calls: dict[int, ToolCall] = {}
    try:
        with httpx.stream(
            "POST",
            f"{config.base_url}/chat/completions",
            headers=_headers(config),
            json=_payload(config, messages, temperature, tools=tools, stream=True),
            timeout=_timeout(),
        ) as response:
            if response.status_code >= 400:
                response.read()
                _raise_for_status(config, response.status_code, with_tools=bool(tools))
            for line in response.iter_lines():
                # Linhas de comentário (": OPENROUTER PROCESSING") mantêm a conexão viva.
                if not line or not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    chunk = json.loads(data)
                except ValueError:
                    continue
                if isinstance(chunk, dict) and chunk.get("error"):
                    raise AssistantProviderError("O serviço de IA interrompeu a resposta. Tente de novo.", kind="interrompida")
                if isinstance(chunk, dict):
                    if isinstance(chunk.get("usage"), dict):
                        usage = chunk["usage"]
                    model = str(chunk.get("model") or model)
                for choice in (chunk.get("choices") or []) if isinstance(chunk, dict) else []:
                    delta = choice.get("delta") or {}
                    piece = delta.get("content")
                    if piece:
                        content.append(piece)
                        yield ("delta", piece)
                    for raw in delta.get("tool_calls") or []:
                        index = int(raw.get("index") or 0)
                        function = raw.get("function") or {}
                        current = calls.setdefault(index, ToolCall(id="", name=""))
                        current.id = raw.get("id") or current.id or f"call_{index}"
                        current.name += function.get("name") or ""
                        current.arguments += function.get("arguments") or ""
    except httpx.HTTPError as exc:
        logger.warning(
            "assistant_provider_unreachable",
            extra={"provider": config.provider, "error_type": exc.__class__.__name__},
        )
        raise AssistantProviderError("O serviço de IA não respondeu. Tente de novo.", kind="sem_resposta") from exc

    result = Completion(
        content="".join(content).strip(),
        tool_calls=[call for _, call in sorted(calls.items()) if call.name] if tools else [],
        usage=usage,
        model=model,
    )
    if not result.content and not result.tool_calls:
        raise EmptyReply()
    logger.info(
        "assistant_reply",
        extra={
            "provider": config.provider,
            "elapsed_ms": int((time.monotonic() - started) * 1000),
            "tool_calls": len(result.tool_calls),
            "streamed": True,
        },
    )
    yield ("done", result)


def chat_completion(messages: list[dict[str, str]], *, temperature: float = 0.4) -> str:
    """Formato antigo: só o texto da resposta."""

    return complete(messages, temperature=temperature).content
