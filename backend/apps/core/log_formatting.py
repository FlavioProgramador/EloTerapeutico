"""Formatadores de log usados pelas settings.

O ``dictConfig`` repassa os argumentos de um formatter sem resolvê-los, então
processadores do structlog precisam ser instâncias criadas em código, nunca
caminhos em string.
"""

from __future__ import annotations

import logging


def json_formatter() -> logging.Formatter:
    """Formatter JSON para logs da stdlib, compatível com Azure Monitor."""

    import structlog

    return structlog.stdlib.ProcessorFormatter(
        foreign_pre_chain=[
            structlog.stdlib.add_log_level,
            structlog.stdlib.add_logger_name,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
        ],
        processors=[
            structlog.stdlib.ProcessorFormatter.remove_processors_meta,
            structlog.processors.format_exc_info,
            structlog.processors.JSONRenderer(ensure_ascii=False),
        ],
    )


__all__ = ["json_formatter"]
