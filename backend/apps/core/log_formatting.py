"""Formatadores de log usados pelas settings.

O ``dictConfig`` repassa os argumentos de um formatter sem resolvê-los, então
processadores do structlog precisam ser instâncias criadas em código, nunca
caminhos em string.
"""

from __future__ import annotations

import logging

# Campos de ``extra=`` que vão para o log. É uma lista fechada: um campo novo só aparece
# depois de entrar aqui, para dado de paciente não vazar por descuido.
LOG_EXTRA_FIELDS = frozenset(
    {
        "action", "automation_id", "channel", "communication_id", "document_id", "elapsed_ms", "environment",
        "error_code", "error_type", "event_type", "exception_type", "export_id", "final", "gateway", "http_status",
        "kind", "operation", "order_public_id", "organization_id", "payment_id", "provider", "query_hash", "reason",
        "record_id", "request_id", "reverted", "row_count", "safe_error_code", "signature_present", "size_bytes",
        "source", "status", "step", "streamed", "submission_id", "task_id", "tool_calls", "truncated", "user_id",
        "view", "webhook_event_id", "with_tools",
    }
)


def json_formatter() -> logging.Formatter:
    """Formatter JSON para logs da stdlib, compatível com Azure Monitor."""

    import structlog

    return structlog.stdlib.ProcessorFormatter(
        foreign_pre_chain=[
            structlog.stdlib.add_log_level,
            structlog.stdlib.add_logger_name,
            structlog.stdlib.ExtraAdder(allow=LOG_EXTRA_FIELDS),
            structlog.processors.TimeStamper(fmt="iso", utc=True),
        ],
        processors=[
            structlog.stdlib.ProcessorFormatter.remove_processors_meta,
            structlog.processors.format_exc_info,
            structlog.processors.JSONRenderer(ensure_ascii=False),
        ],
    )


__all__ = ["LOG_EXTRA_FIELDS", "json_formatter"]
