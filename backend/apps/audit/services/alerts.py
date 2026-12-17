"""Alerta de falhas na escrita da auditoria.

A política padrão é fail-open: se o registro falha, a operação do usuário
continua. Sem alerta, a trilha poderia ficar parada por dias sem ninguém notar.
Aqui cada falha soma num contador por hora no cache, e a primeira falha de cada
hora:

- gera um log ``CRITICAL`` (o Sentry, quando ligado, recebe como evento);
- agenda um e-mail para ``AUDIT_ALERT_EMAILS``, se houver destinatários.

As falhas seguintes da mesma hora só contam, para não inundar ninguém. O
contador das últimas 24 horas aparece no painel do Django Admin.

Nada aqui recebe conteúdo do evento: só ação, origem e tipo da exceção.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

logger = logging.getLogger(__name__)

CACHE_PREFIX = "audit:write-failures:"
WINDOW_HOURS = 24
# Um pouco mais que a janela, para a soma das 24 horas nunca perder um balde.
BUCKET_TIMEOUT_SECONDS = (WINDOW_HOURS + 2) * 3600


def _bucket_key(moment: datetime) -> str:
    return f"{CACHE_PREFIX}{moment.astimezone(UTC):%Y%m%d%H}"


def _increment(key: str) -> int:
    cache.add(key, 0, timeout=BUCKET_TIMEOUT_SECONDS)
    try:
        return cache.incr(key)
    except ValueError:
        # A chave expirou entre o add e o incr.
        cache.set(key, 1, timeout=BUCKET_TIMEOUT_SECONDS)
        return 1


def report_audit_write_failure(*, action: str, source: str, exception_type: str) -> None:
    """Conta a falha e avisa na primeira de cada hora. Nunca levanta exceção."""

    now = timezone.now()
    try:
        count_this_hour = _increment(_bucket_key(now))
    except Exception:
        # Cache fora do ar costuma vir junto com o banco fora do ar: sem como
        # deduplicar, avisa sempre.
        count_this_hour = 1

    if count_this_hour != 1:
        return

    logger.critical(
        "audit_log_write_failures_started",
        extra={"action": action, "source": source, "exception_type": exception_type},
    )
    if not getattr(settings, "AUDIT_ALERT_EMAILS", None):
        return
    try:
        from apps.audit.tasks import send_audit_failure_alert

        send_audit_failure_alert.delay(
            action=action,
            source=source,
            exception_type=exception_type,
            started_at=now.isoformat(),
        )
    except Exception:
        logger.exception("audit_alert_dispatch_failed")


def audit_write_failures_last_24h() -> int:
    """Soma das falhas registradas nas últimas 24 horas (0 se o cache falhar)."""

    now = timezone.now()
    keys = [_bucket_key(now - timedelta(hours=offset)) for offset in range(WINDOW_HOURS)]
    try:
        return sum(int(value) for value in cache.get_many(keys).values())
    except Exception:
        logger.warning("audit_failure_counter_unavailable")
        return 0
