import ast
import io
import json
import logging
import logging.config
from pathlib import Path

import pytest

from apps.core.log_formatting import LOG_EXTRA_FIELDS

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
    assert payload["request_id"] == "req-1"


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
    source = (Path(__file__).resolve().parents[3] / "config" / "settings" / "production.py").read_text(
        encoding="utf-8"
    )
    assert '"()": "apps.core.log_formatting.json_formatter"' in source
    assert '"processor": "structlog' not in source


def test_fields_outside_the_list_stay_out_of_the_log():
    stream = io.StringIO()

    _configure(stream).warning("evento", extra={"exception_type": "ValueError", "patient_name": "Paciente Fictícia"})

    assert json.loads(stream.getvalue())["exception_type"] == "ValueError"
    assert "Fictícia" not in stream.getvalue()


def test_every_extra_field_used_in_the_code_is_listed():
    """Campo fora da lista some do log de produção sem aviso."""

    apps = Path(__file__).resolve().parents[2]
    missing = set()
    for path in apps.rglob("*.py"):
        if "tests" in path.parts:
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if not isinstance(node, ast.Call):
                continue
            for keyword in node.keywords:
                if keyword.arg == "extra" and isinstance(keyword.value, ast.Dict):
                    names = {key.value for key in keyword.value.keys if isinstance(key, ast.Constant)}
                    missing |= {f"{path.name}: {name}" for name in names - LOG_EXTRA_FIELDS}
    assert not missing
