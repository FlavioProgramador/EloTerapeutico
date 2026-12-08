"""Registro de eventos das páginas públicas, sem dados de quem visitou."""

from __future__ import annotations

import re
from urllib.parse import urlsplit

from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from .models import SiteMetric

# Só páginas públicas de divulgação. Rotas com token (portal, links de paciente,
# agendamento por clínica) nunca entram, nem por engano do cliente.
_PATH = re.compile(r"^/(?:|modulos(?:/[a-z-]{1,40})?|recursos|para-pacientes|seguranca|precos|register)$")
_SOURCE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,39}$")
_HOST = re.compile(r"^[a-z0-9.-]{1,60}$")
_BOT = re.compile(r"bot|crawl|spider|slurp|headless|preview|monitor|lighthouse|curl|wget|python", re.I)
MOBILE_MAX_WIDTH = 767


def normalize_path(raw: object) -> str | None:
    if not isinstance(raw, str):
        return None
    path = raw.split("?", 1)[0].split("#", 1)[0].lower()
    if len(path) > 1:
        path = path.rstrip("/")
    return path if _PATH.match(path) else None


def source_of(*, utm_source: object, referrer: object, internal: object = False) -> str:
    """Campanha (`utm_source`) se houver; senão o site de origem; senão "direto".

    `internal` vem do navegador: o backend fica atrás do BFF e não sabe o domínio
    público da página.
    """
    if isinstance(utm_source, str):
        candidate = utm_source.strip().lower()[:40]
        if _SOURCE.match(candidate):
            return candidate
    if internal is True:
        return "interno"
    if isinstance(referrer, str) and referrer:
        host = (urlsplit(referrer).hostname or "").lower().removeprefix("www.")
        if host and _HOST.match(host):
            return host
    return "direto"


def device_of(width: object) -> str:
    if isinstance(width, int | float) and 0 < width <= MOBILE_MAX_WIDTH:
        return SiteMetric.Device.MOBILE
    return SiteMetric.Device.DESKTOP


def is_bot(user_agent: str) -> bool:
    return not user_agent or bool(_BOT.search(user_agent))


def record(*, event: str, path: str, source: str, device: str) -> None:
    """Soma 1 no contador da combinação; cria a linha na primeira vez."""
    key = {"day": timezone.localdate(), "path": path, "event": event, "source": source, "device": device}
    updated = SiteMetric.objects.filter(**key).update(count=F("count") + 1)
    if updated:
        return
    try:
        with transaction.atomic():
            SiteMetric.objects.create(**key, count=1)
    except IntegrityError:
        # Outro pedido criou a mesma linha ao mesmo tempo.
        SiteMetric.objects.filter(**key).update(count=F("count") + 1)
