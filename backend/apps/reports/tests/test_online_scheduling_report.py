"""Relatório do agendamento online com dados fictícios."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.tests.test_system_notifications import add_member, client_for, make_organization, make_user
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import BookingPageVisit, OnlineBookingRequest
from apps.scheduling.tests.test_online_booking import (  # noqa: F401  (fixtures)
    PUBLIC,
    REQUESTS,
    _book,
    _fresh_rate_limits,
    _open,
    _tomorrow_at,
)

pytestmark = pytest.mark.django_db

URL = "/api/v1/reports/online-scheduling/"


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.relatorio@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-relatorio")
    return {"therapist": therapist, "organization": organization}


def _report(client):
    response = client.get(URL)
    assert response.status_code == 200, response.content
    return response.json()


def _owner(clinic):
    OrganizationMembership.objects.filter(user=clinic["therapist"], organization=clinic["organization"]).update(
        role=OrganizationMembership.Role.OWNER
    )
    return client_for(clinic["therapist"], clinic["organization"])


def test_disabled_until_someone_opens_the_agenda(clinic):
    data = _report(_owner(clinic))
    assert data["enabled"] is False
    _open(clinic)
    assert _report(_owner(clinic))["enabled"] is True


def test_counts_visits_requests_and_answers(clinic):
    profile = _open(clinic)
    page = f"{PUBLIC}{clinic['organization'].slug}/"
    for agent in ("navegador-a", "navegador-a", "navegador-b"):
        APIClient(HTTP_USER_AGENT=agent).get(page)
    for hour, email in ((9, "a@example.test"), (10, "b@example.test"), (11, "c@example.test")):
        assert _book(clinic, profile, _tomorrow_at(hour), email=email).status_code == 201
    first, second, _ = OnlineBookingRequest.objects.order_by("start_time")
    OnlineBookingRequest.objects.filter(pk=first.pk).update(created_at=timezone.now() - timedelta(minutes=30))
    team = _owner(clinic)
    assert team.post(f"{REQUESTS}{first.pk}/confirm/").status_code == 200
    assert team.post(f"{REQUESTS}{second.pk}/decline/", {"reason": ""}, format="json").status_code == 200

    data = _report(team)
    kpis = data["kpis"]
    assert data["enabled"] is True
    assert [kpis["views"], kpis["unique_views"], kpis["requests"], kpis["pending_requests"]] == [3, 2, 3, 1]
    assert kpis["conversion_rate"] == 100  # 3 pedidos para 2 visitantes: limitado a 100%
    assert 0 < kpis["average_approval_minutes"] < 40
    assert {key: value["count"] for key, value in data["statuses"].items()} == {"approved": 1, "pending": 1, "rejected": 1}
    assert data["statuses"]["approved"]["percentage"] == 33.3


def test_visit_keeps_no_ip_or_browser(clinic):
    _open(clinic)
    APIClient(HTTP_USER_AGENT="navegador-ficticio", REMOTE_ADDR="203.0.113.9").get(f"{PUBLIC}{clinic['organization'].slug}/")
    visit = BookingPageVisit.objects.get()
    assert len(visit.visitor) == 64 and "203.0.113.9" not in visit.visitor and "navegador" not in visit.visitor


def test_limited_therapist_sees_only_own_requests(clinic):
    profile = _open(clinic)
    _book(clinic, profile, _tomorrow_at(9))
    colleague = make_user("colega.relatorio@example.test", "Colega Fictícia")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    data = _report(client_for(colleague, clinic["organization"]))
    assert data["kpis"]["requests"] == 0 and data["enabled"] is False
