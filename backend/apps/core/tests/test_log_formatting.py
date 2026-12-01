import io
import json
import logging
import logging.config

import pytest

pytest.importorskip("structlog")


def _configure(stream: io.StringIO) -> logging.Logger:
    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "formatters": {"json": {"()": "apps.core.log_formatting.json_formatter"}},
            "handlers": {
                "memory": {
                    "class": "logging.StreamHandler",
                    "formatter": "json",
                    "stream": stream,
                }
            },
            "loggers": {
                "elo.log-formatting-test": {
                    "handlers": ["memory"],
                    "level": "INFO",
                    "propagate": False,
                }
            },
        }
    )
    return logging.getLogger("elo.log-formatting-test")


def test_json_formatter_emits_one_json_object_per_record():
    stream = io.StringIO()
    logger = _configure(stream)

    logger.warning("evento_de_teste", extra={"request_id": "req-1"})

    payload = json.loads(stream.getvalue().strip())
    assert payload["event"] == "evento_de_teste"
    assert payload["level"] == "warning"
    assert payload["logger"] == "elo.log-formatting-test"
    assert "timestamp" in payload


def test_json_formatter_serializes_exceptions():
    stream = io.StringIO()
    logger = _configure(stream)

    try:
        raise ValueError("falha sintética")
    except ValueError:
        logger.exception("operacao_falhou")

    payload = json.loads(stream.getvalue().strip())
    assert payload["event"] == "operacao_falhou"
    assert "ValueError" in payload["exception"]


def test_production_settings_use_formatter_factory():
    from pathlib import Path

    source = (Path(__file__).resolve().parents[3] / "config" / "settings" / "production.py").read_text(
        encoding="utf-8"
    )
    assert '"()": "apps.core.log_formatting.json_formatter"' in source
    assert '"processor": "structlog' not in source
