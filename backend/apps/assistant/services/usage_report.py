"""Painel de uso da Lia: pedidos, falhas, modelos, tokens, custo e limite.

Cada pessoa vê o próprio uso. Dono e admin (``organization.manage_settings``)
veem também a clínica inteira, por pessoa, por modelo e por dia. Nada aqui
tem texto de conversa ou dado de paciente.
"""

from __future__ import annotations

import re
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.db.models import Avg, Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.organizations.permissions.capabilities import has_capability

from .providers import provider_config

MAX_DAYS = 90
_PERIODS = {"s": ("segundo", 1), "m": ("minuto", 60), "h": ("hora", 3600), "d": ("dia", 86400)}


def _decimal(value) -> Decimal | None:
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except (InvalidOperation, ValueError):
        return None
    return number if number >= 0 else None


def price() -> dict:
    input_price = _decimal(getattr(settings, "ASSISTANT_PRICE_INPUT_PER_MTOK", "") or "x")
    output_price = _decimal(getattr(settings, "ASSISTANT_PRICE_OUTPUT_PER_MTOK", "") or "x")
    configured = input_price is not None and output_price is not None
    return {
        "configured": configured,
        "currency": (getattr(settings, "ASSISTANT_PRICE_CURRENCY", "") or "USD").upper()[:3],
        "input_per_mtok": str(input_price) if configured else None,
        "output_per_mtok": str(output_price) if configured else None,
    }


def rate_limit() -> tuple[int, str, int]:
    """``"30/h"`` → (30, "hora", 3600). Formato inesperado cai no padrão."""

    raw = str(getattr(settings, "ASSISTANT_RATE_LIMIT", "30/h") or "30/h")
    match = re.fullmatch(r"\s*(\d+)\s*/\s*(\d*)\s*([smhd])\w*\s*", raw)
    if not match:
        return 30, "hora", 3600
    count, multiplier, unit = int(match.group(1)), int(match.group(2) or 1), match.group(3)
    label, seconds = _PERIODS[unit]
    return count, label, seconds * multiplier


def _cost(prompt: int, completion: int, current: dict) -> str | None:
    if not current["configured"]:
        return None
    total = (
        Decimal(prompt) * Decimal(current["input_per_mtok"]) + Decimal(completion) * Decimal(current["output_per_mtok"])
    ) / Decimal(1_000_000)
    return str(total.quantize(Decimal("0.0001")))


_FAILED = Q(status__in=["failed", "rate_limited"])
_AGGREGATES = {
    "requests": Count("request", distinct=True),
    "calls": Count("id"),
    "failures": Count("id", filter=_FAILED),
    "rate_limited": Count("id", filter=Q(status="rate_limited")),
    "sum_prompt": Sum("prompt_tokens"),
    "sum_completion": Sum("completion_tokens"),
    "without_tokens": Count("id", filter=Q(status="ok", prompt_tokens__isnull=True)),
    "avg_ms": Avg("elapsed_ms", filter=Q(status="ok")),
}


def _totals(queryset, current: dict) -> dict:
    data = queryset.aggregate(**_AGGREGATES)
    prompt, completion = data["sum_prompt"] or 0, data["sum_completion"] or 0
    return {
        "requests": data["requests"],
        "calls": data["calls"],
        "failures": data["failures"],
        "rate_limited": data["rate_limited"],
        "prompt_tokens": prompt,
        "completion_tokens": completion,
        "without_tokens": data["without_tokens"],
        "avg_ms": round(data["avg_ms"]) if data["avg_ms"] is not None else None,
        "cost": _cost(prompt, completion, current),
    }


def _failure(row, *, with_person: bool) -> dict:
    item = {
        "at": timezone.localtime(row.created_at).isoformat(),
        "status": row.status,
        "error": row.error,
        "model": row.model,
        "feature": row.feature,
    }
    if with_person:
        item["person"] = (getattr(row.user, "full_name", "") or getattr(row.user, "email", "")) if row.user_id else ""
    return item


def build_usage_report(*, user, organization, membership, days: int = 30) -> dict:
    from apps.assistant.models import AssistantUsage

    days = max(1, min(int(days or 30), MAX_DAYS))
    now = timezone.now()
    since = now - timedelta(days=days)
    current = price()
    limit_count, limit_period, limit_seconds = rate_limit()
    config = provider_config()

    rows = (
        AssistantUsage.objects.filter(organization=organization)
        if organization
        else AssistantUsage.objects.filter(organization__isnull=True)
    )
    mine = rows.filter(user=user)
    in_period = mine.filter(created_at__gte=since)

    report: dict = {
        "days": days,
        "provider": {"label": config.label, "model": config.model} if config else None,
        "price": current,
        "limit": {
            "max": limit_count,
            "period": limit_period,
            "used": mine.filter(created_at__gte=now - timedelta(seconds=limit_seconds))
            .values("request")
            .distinct()
            .count(),
        },
        "mine": _totals(in_period, current),
        "failures": [
            _failure(row, with_person=False) for row in in_period.filter(_FAILED).order_by("-created_at")[:10]
        ],
        "clinic": None,
    }

    if organization is not None and has_capability(membership, "organization.manage_settings"):
        clinic = rows.filter(created_at__gte=since)
        people = (
            clinic.values("user_id", "user__full_name", "user__email")
            .annotate(
                **{
                    key: value
                    for key, value in _AGGREGATES.items()
                    if key in {"requests", "failures", "sum_prompt", "sum_completion"}
                }
            )
            .order_by("-requests")[:50]
        )
        report["clinic"] = {
            "totals": _totals(clinic, current),
            "people": [
                {
                    "name": item["user__full_name"] or item["user__email"] or "Pessoa removida",
                    "requests": item["requests"],
                    "failures": item["failures"],
                    "tokens": (item["sum_prompt"] or 0) + (item["sum_completion"] or 0),
                    "cost": _cost(item["sum_prompt"] or 0, item["sum_completion"] or 0, current),
                }
                for item in people
            ],
            "models": [
                {"model": item["model"] or "não informado", "calls": item["calls"], "failures": item["failures"]}
                for item in clinic.values("model")
                .annotate(calls=Count("id"), failures=Count("id", filter=_FAILED))
                .order_by("-calls")[:10]
            ],
            "by_day": [
                {"date": item["day"].isoformat(), "requests": item["requests"], "failures": item["failures"]}
                for item in clinic.annotate(day=TruncDate("created_at"))
                .values("day")
                .annotate(requests=Count("request", distinct=True), failures=Count("id", filter=_FAILED))
                .order_by("day")
            ],
        }
        report["failures"] = [
            _failure(row, with_person=True)
            for row in clinic.filter(_FAILED).select_related("user").order_by("-created_at")[:10]
        ]
    return report
