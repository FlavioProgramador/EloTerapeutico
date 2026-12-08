"""Saúde da fila de envios: mostra se o processador está dando conta do que venceu.

Não há heartbeat próprio do processador. O sinal usado é o efeito dele: se há
mensagens vencidas há mais tempo que o limite, ou presas em processamento, o
processador parou ou não está acompanhando. Isso pega tanto o processo morto
quanto o processo vivo e travado.

O endpoint é público para monitores externos, por isso responde só o estado e a
idade da pendência mais antiga, sem contagens, organizações ou conteúdo.
"""

from __future__ import annotations

import logging
from datetime import timedelta

from django.conf import settings
from django.db.models import Min, Q
from django.db.models.functions import Coalesce
from django.http import HttpRequest, JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_GET

from apps.communications.models import Communication

logger = logging.getLogger(__name__)

DEFAULT_MAX_DELAY_MINUTES = 15


def _due_filter(now) -> Q:
    """Mesmo critério do processador para o que já deveria ter saído."""

    return (
        (Q(status=Communication.Status.QUEUED) & (Q(next_retry_at__isnull=True) | Q(next_retry_at__lte=now)))
        | Q(status=Communication.Status.SCHEDULED, scheduled_at__lte=now)
    ) & (Q(expires_at__isnull=True) | Q(expires_at__gt=now))


def queue_health(*, now=None) -> dict[str, object]:
    """Retorna o estado da fila: ``ok``, ``delayed`` ou ``error``."""

    now = now or timezone.now()
    max_delay = timedelta(
        minutes=getattr(
            settings,
            "COMMUNICATIONS_HEALTH_MAX_DELAY_MINUTES",
            DEFAULT_MAX_DELAY_MINUTES,
        )
    )
    processing_timeout = timedelta(minutes=getattr(settings, "COMMUNICATIONS_PROCESSING_TIMEOUT_MINUTES", 15))

    try:
        due_since = (
            Communication.objects.filter(_due_filter(now), archived_at__isnull=True)
            .annotate(due_at=Coalesce("next_retry_at", "scheduled_at", "queued_at", "created_at"))
            .aggregate(oldest=Min("due_at"))["oldest"]
        )
        stuck_processing = Communication.objects.filter(
            status=Communication.Status.PROCESSING,
            processing_started_at__lt=now - processing_timeout,
        ).exists()
    except Exception as exc:
        logger.warning(
            "communications_queue_health_failed",
            extra={"exception_type": exc.__class__.__name__},
        )
        return {"status": "error", "oldest_pending_minutes": None}

    oldest_minutes = max(0, int((now - due_since).total_seconds() // 60)) if due_since else 0
    delayed = stuck_processing or (due_since is not None and now - due_since > max_delay)
    return {
        "status": "delayed" if delayed else "ok",
        "oldest_pending_minutes": oldest_minutes,
    }


@require_GET
def communications_queue_health(request: HttpRequest) -> JsonResponse:
    """200 quando a fila anda; 503 quando há envio atrasado ou o banco falhou."""

    result = queue_health()
    return JsonResponse(result, status=200 if result["status"] == "ok" else 503)
