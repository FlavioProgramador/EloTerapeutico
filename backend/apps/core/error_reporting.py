"""Envio opcional de erros ao Sentry, com dados de paciente removidos antes.

Só liga quando ``SENTRY_DSN`` está configurada. Sem ela (ou sem o pacote
``sentry-sdk`` instalado) nada muda: os erros continuam apenas nos logs.

O que sai do servidor é o mínimo para achar o erro: tipo da exceção, pilha de
chamadas (sem variáveis locais), rota e id interno do usuário. Corpo da
requisição, cookies, query string, cabeçalhos não técnicos, e-mail, nome e
qualquer campo com nome sensível são descartados em ``scrub_event``. Mensagens
de exceção passam por uma redação de e-mails, CPFs e sequências longas de
dígitos, porque às vezes carregam o valor que falhou na validação.

Este módulo é importado pelas settings, então não pode tocar em modelos.
"""

from __future__ import annotations

import logging
import re
from typing import Any

logger = logging.getLogger(__name__)

FILTERED = "[filtrado]"

# Cabeçalhos úteis para diagnóstico e que não identificam ninguém.
SAFE_HEADERS = frozenset({"accept", "content-type", "content-length", "user-agent", "x-request-id"})

SENSITIVE_KEY = re.compile(
    r"pass|senha|secret|token|auth|cookie|session|csrf|key|dsn|"
    r"cpf|rg\b|email|e-mail|phone|telefone|celular|whatsapp|address|endereco|"
    r"name|nome|birth|nascimento|body|content|conteudo|note|nota|anota|"
    r"record|prontuario|evolu|diagn|cid\b|medica|queixa|patient|paciente",
    re.IGNORECASE,
)

EMAIL = re.compile(r"[\w.+-]+@[\w-]+(\.[\w-]+)+")
CPF = re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b")
LONG_DIGITS = re.compile(r"\d{8,}")


def redact_text(value: str) -> str:
    """Remove e-mails, CPFs e números longos (telefone, documento) de um texto."""

    value = EMAIL.sub("[e-mail]", value)
    value = CPF.sub("[documento]", value)
    return LONG_DIGITS.sub("[número]", value)


def _scrub_mapping(data: Any) -> Any:
    if isinstance(data, dict):
        return {
            key: FILTERED if isinstance(key, str) and SENSITIVE_KEY.search(key) else _scrub_mapping(value)
            for key, value in data.items()
        }
    if isinstance(data, list):
        return [_scrub_mapping(item) for item in data]
    if isinstance(data, str):
        return redact_text(data)
    return data


def _scrub_request(request: dict[str, Any]) -> dict[str, Any]:
    headers = request.get("headers") or {}
    cleaned: dict[str, Any] = {
        "method": request.get("method"),
        # A URL sem query string: ids de rota são técnicos, filtros não.
        "url": (request.get("url") or "").split("?", 1)[0],
        "headers": {
            name: value for name, value in headers.items() if isinstance(name, str) and name.lower() in SAFE_HEADERS
        },
    }
    return {key: value for key, value in cleaned.items() if value}


def scrub_event(event: dict[str, Any], hint: dict[str, Any] | None = None) -> dict[str, Any]:
    """``before_send``: tira do evento tudo que possa identificar paciente ou usuário."""

    if "request" in event:
        event["request"] = _scrub_request(event["request"] or {})

    user = event.get("user") or {}
    event["user"] = {"id": user["id"]} if user.get("id") else {}

    for exception in (event.get("exception") or {}).get("values") or []:
        if isinstance(exception.get("value"), str):
            exception["value"] = redact_text(exception["value"])
        for frame in (exception.get("stacktrace") or {}).get("frames") or []:
            frame.pop("vars", None)

    logentry = event.get("logentry")
    if isinstance(logentry, dict):
        logentry.pop("params", None)
        if isinstance(logentry.get("message"), str):
            logentry["message"] = redact_text(logentry["message"])
        if isinstance(logentry.get("formatted"), str):
            logentry["formatted"] = redact_text(logentry["formatted"])
    if isinstance(event.get("message"), str):
        event["message"] = redact_text(event["message"])

    # "contexts" fica: é gerado pelo SDK (sistema, runtime, ids de trace).
    for section in ("extra", "tags"):
        if section in event:
            event[section] = _scrub_mapping(event[section])

    breadcrumbs = event.get("breadcrumbs")
    values = breadcrumbs.get("values") if isinstance(breadcrumbs, dict) else breadcrumbs
    for crumb in values or []:
        crumb.pop("data", None)
        if isinstance(crumb.get("message"), str):
            crumb["message"] = redact_text(crumb["message"])

    event.pop("server_name", None)
    return event


def init_error_reporting(
    *,
    dsn: str,
    environment: str,
    release: str | None = None,
    traces_sample_rate: float = 0.0,
) -> bool:
    """Liga o Sentry quando há DSN. Retorna se ficou ligado."""

    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        logger.warning("error_reporting_sdk_missing")
        return False

    # Any: o CI checa tipos sem o sentry-sdk instalado; com ele, o tipo do
    # callback do SDK é mais estreito que dict. Assim vale nos dois casos.
    scrubber: Any = scrub_event
    sentry_sdk.init(
        dsn=dsn,
        environment=environment,
        release=release or None,
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size="never",
        traces_sample_rate=traces_sample_rate,
        before_send=scrubber,
        before_send_transaction=scrubber,
    )
    return True
