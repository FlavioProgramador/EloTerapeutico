"""Resumo da medição para o admin interno."""

from __future__ import annotations

from datetime import timedelta

from django.db.models import Sum
from django.utils import timezone

from .models import SiteMetric


def summary(*, days: int = 30, top: int = 8) -> dict:
    since = timezone.localdate() - timedelta(days=days - 1)
    rows = SiteMetric.objects.filter(day__gte=since)
    totals = {item["event"]: item["total"] for item in rows.values("event").annotate(total=Sum("count"))}
    views = totals.get(SiteMetric.Event.VIEW, 0)
    trial = totals.get(SiteMetric.Event.CTA_TRIAL, 0)
    signups = totals.get(SiteMetric.Event.SIGNUP, 0)
    page_views = rows.filter(event=SiteMetric.Event.VIEW)

    def ranked(field: str):
        return list(page_views.values(field).annotate(total=Sum("count")).order_by("-total", field)[:top])

    return {
        "days": days,
        "views": views,
        "cta_trial": trial,
        "cta_checkout": totals.get(SiteMetric.Event.CTA_CHECKOUT, 0),
        "signups": signups,
        # Proporções aproximadas: sem identificar visitantes, são razões entre contagens.
        "trial_rate": round(trial * 100 / views, 1) if views else None,
        "signup_rate": round(signups * 100 / views, 1) if views else None,
        "pages": ranked("path"),
        "sources": ranked("source"),
        "devices": ranked("device"),
    }
