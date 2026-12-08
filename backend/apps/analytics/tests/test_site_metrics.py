"""Medição das páginas públicas: só contagens agregadas, nada de quem visitou."""

import json

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.analytics.models import SiteMetric
from apps.analytics.selectors import summary
from apps.analytics.services import normalize_path, source_of

pytestmark = pytest.mark.django_db
URL = "/api/v1/public/metrics/event/"
BROWSER = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131 Safari/537.36"


def _send(payload, *, agent=BROWSER, raw=None):
    body = raw if raw is not None else json.dumps(payload)
    return APIClient().post(URL, data=body, content_type="application/json", HTTP_USER_AGENT=agent)


def test_view_is_counted_without_visitor_data():
    for _ in range(2):
        response = _send(
            {"event": "view", "path": "/precos?utm_x=1", "referrer": "https://www.google.com/search?q=x", "width": 390}
        )
        assert response.status_code == 204

    row = SiteMetric.objects.get()
    assert (row.path, row.event, row.source, row.device, row.count) == ("/precos", "view", "google.com", "celular", 2)
    stored = {field.name for field in SiteMetric._meta.get_fields()}
    assert not stored & {"ip", "user_agent", "visitor", "session", "user"}
    assert not response.cookies


def test_campaign_wins_over_referrer_and_internal_navigation_is_marked():
    _send({"event": "cta_trial", "path": "/", "utm_source": "Instagram", "referrer": "https://l.facebook.com/"})
    _send({"event": "view", "path": "/modulos/agenda", "internal": True, "width": 1440})

    assert SiteMetric.objects.get(event="cta_trial").source == "instagram"
    internal = SiteMetric.objects.get(event="view")
    assert (internal.source, internal.device) == ("interno", "computador")


@pytest.mark.parametrize(
    "payload",
    [
        {"event": "view", "path": "/portal/abc123token"},
        {"event": "view", "path": "/agendar/clinica-x"},
        {"event": "view", "path": "/dashboard"},
        {"event": "apagar", "path": "/"},
        {"event": "view"},
        ["view", "/"],
    ],
)
def test_unknown_events_and_private_pages_are_ignored(payload):
    assert _send(payload).status_code == 204
    assert not SiteMetric.objects.exists()


def test_bots_and_bad_bodies_are_ignored():
    assert _send({"event": "view", "path": "/"}, agent="Googlebot/2.1").status_code == 204
    assert _send({"event": "view", "path": "/"}, agent="").status_code == 204
    assert _send(None, raw="{nope").status_code == 204
    assert _send(None, raw=json.dumps({"event": "view", "path": "/", "pad": "x" * 3000})).status_code == 204
    assert not SiteMetric.objects.exists()


def test_path_and_source_rules():
    assert normalize_path("/Precos/") == "/precos"
    assert normalize_path("/") == "/"
    assert normalize_path("/modulos/lia#topo") == "/modulos/lia"
    assert normalize_path("/register?plan=premium") == "/register"
    assert normalize_path(42) is None
    assert source_of(utm_source="<script>", referrer="", internal=False) == "direto"
    assert source_of(utm_source=None, referrer="not a url", internal=False) == "direto"


def test_summary_rates_and_rankings():
    for event, count in (("view", 200), ("cta_trial", 10), ("signup", 4)):
        SiteMetric.objects.create(
            day=timezone.localdate(), path="/", event=event, source="direto", device="computador", count=count
        )
    data = summary()
    assert (data["views"], data["cta_trial"], data["signups"]) == (200, 10, 4)
    assert (data["trial_rate"], data["signup_rate"]) == (5.0, 2.0)
    assert data["pages"][0] == {"path": "/", "total": 200}


def test_admin_is_read_only_for_staff(client):
    staff = get_user_model().objects.create_user(
        email="staff@example.test", full_name="Equipe Fictícia", is_staff=True, is_superuser=True
    )
    client.force_login(staff)
    _send({"event": "view", "path": "/"})
    response = client.get("/admin/analytics/sitemetric/")
    assert response.status_code == 200
    assert "Visitas às páginas" in response.content.decode()
    assert client.get("/admin/analytics/sitemetric/add/").status_code == 403
