"""Envio opcional de erros: desligado sem DSN e sem dados pessoais quando ligado."""

from __future__ import annotations

import sys
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from apps.core.error_reporting import init_error_reporting, redact_text, scrub_event


def _event() -> dict:
    return {
        "request": {
            "method": "POST",
            "url": "https://api.exemplo.test/api/v1/patients/12/?search=Maria",
            "query_string": "search=Maria",
            "data": {"full_name": "Paciente Fictícia", "notes": "queixa clínica"},
            "cookies": {"sessionid": "abc"},
            "headers": {
                "Authorization": "Bearer xyz",
                "Cookie": "sessionid=abc",
                "User-Agent": "Mozilla/5.0",
                "Content-Type": "application/json",
            },
        },
        "user": {"id": "7", "email": "pessoa@example.test", "username": "pessoa", "ip_address": "10.0.0.1"},
        "exception": {
            "values": [
                {
                    "type": "ValidationError",
                    "value": "E-mail pessoa@example.test e CPF 123.456.789-09 inválidos; tel 11987654321",
                    "stacktrace": {"frames": [{"function": "save", "vars": {"patient": "Paciente Fictícia"}}]},
                }
            ]
        },
        "extra": {"patient_name": "Paciente Fictícia", "attempt": 2, "nested": {"email": "x@example.test"}},
        "tags": {"endpoint": "patients"},
        "breadcrumbs": {"values": [{"category": "query", "message": "SELECT 1", "data": {"params": ["Maria"]}}]},
        "server_name": "host-interno",
        "contexts": {"runtime": {"name": "CPython"}},
    }


def test_scrub_event_drops_request_payload_and_identity():
    event = scrub_event(_event())

    assert event["request"] == {
        "method": "POST",
        "url": "https://api.exemplo.test/api/v1/patients/12/",
        "headers": {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json"},
    }
    assert event["user"] == {"id": "7"}
    assert "server_name" not in event


def test_scrub_event_redacts_exception_text_and_frame_variables():
    exception = scrub_event(_event())["exception"]["values"][0]

    assert "pessoa@example.test" not in exception["value"]
    assert "123.456.789-09" not in exception["value"]
    assert "11987654321" not in exception["value"]
    assert "vars" not in exception["stacktrace"]["frames"][0]


def test_scrub_event_filters_sensitive_keys_and_breadcrumb_data():
    event = scrub_event(_event())

    assert event["extra"] == {"patient_name": "[filtrado]", "attempt": 2, "nested": {"email": "[filtrado]"}}
    assert event["tags"] == {"endpoint": "patients"}
    assert event["breadcrumbs"]["values"][0] == {"category": "query", "message": "SELECT 1"}
    assert event["contexts"] == {"runtime": {"name": "CPython"}}


def test_scrubbed_event_has_no_personal_value_anywhere():
    text = repr(scrub_event(_event()))

    for value in ("Paciente Fictícia", "pessoa@example.test", "Bearer xyz", "abc", "Maria", "10.0.0.1", "queixa"):
        assert value not in text


def test_redact_text_keeps_ordinary_messages():
    assert redact_text("Falha ao gerar recibo 42") == "Falha ao gerar recibo 42"


def test_without_dsn_nothing_is_initialized():
    fake_sdk = SimpleNamespace(init=MagicMock())
    with patch.dict(sys.modules, {"sentry_sdk": fake_sdk}):
        assert init_error_reporting(dsn="", environment="production") is False
    fake_sdk.init.assert_not_called()


def test_with_dsn_sdk_starts_without_default_pii_and_with_scrubber():
    fake_sdk = SimpleNamespace(init=MagicMock())
    with patch.dict(sys.modules, {"sentry_sdk": fake_sdk}):
        assert init_error_reporting(dsn="https://chave@sentry.example.test/1", environment="staging") is True

    kwargs = fake_sdk.init.call_args.kwargs
    assert kwargs["send_default_pii"] is False
    assert kwargs["include_local_variables"] is False
    assert kwargs["max_request_body_size"] == "never"
    assert kwargs["before_send"] is scrub_event
    assert kwargs["traces_sample_rate"] == 0.0


def test_missing_sdk_with_dsn_does_not_break_startup():
    with patch.dict(sys.modules, {"sentry_sdk": None}):
        assert init_error_reporting(dsn="https://chave@sentry.example.test/1", environment="production") is False
