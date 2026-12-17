"""Alerta quando a escrita da auditoria falha (política fail-open)."""

from __future__ import annotations

import logging
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core import mail
from django.core.cache import cache
from django.test import RequestFactory, override_settings
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event
from apps.audit.services.alerts import (
    audit_write_failures_last_24h,
    report_audit_write_failure,
)
from apps.core.admin.dashboard import dashboard_callback
from apps.users.models import User


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()
    yield
    cache.clear()


def _fail_create(**kwargs):
    raise RuntimeError("banco fora do ar com texto do paciente")


def _failures(count: int) -> None:
    for _ in range(count):
        report_audit_write_failure(action="view", source="api", exception_type="RuntimeError")


@pytest.mark.django_db
@override_settings(AUDIT_ALERT_EMAILS=["ops@example.test"])
def test_first_failure_of_the_hour_alerts_once(monkeypatch, caplog):
    monkeypatch.setattr(AuditLog.objects, "create", _fail_create)

    with caplog.at_level(logging.CRITICAL, logger="apps.audit.services.alerts"):
        for _ in range(3):
            record_audit_event(action=AuditLog.Action.VIEW, on_commit=False)

    critical = [r for r in caplog.records if r.message == "audit_log_write_failures_started"]
    assert len(critical) == 1
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == ["ops@example.test"]
    assert audit_write_failures_last_24h() == 3


@pytest.mark.django_db
@override_settings(AUDIT_ALERT_EMAILS=["ops@example.test"])
def test_alert_email_carries_no_event_content(monkeypatch):
    monkeypatch.setattr(AuditLog.objects, "create", _fail_create)

    record_audit_event(
        action=AuditLog.Action.VIEW,
        resource_repr="Paciente Fictício",
        metadata={"nota": "conteúdo clínico"},
        on_commit=False,
    )

    body = mail.outbox[0].body
    assert "RuntimeError" in body
    for leaked in ("Paciente Fictício", "conteúdo clínico", "texto do paciente"):
        assert leaked not in body


@override_settings(AUDIT_ALERT_EMAILS=[])
def test_without_recipients_only_logs(caplog):
    with caplog.at_level(logging.CRITICAL, logger="apps.audit.services.alerts"):
        _failures(1)

    assert any(r.message == "audit_log_write_failures_started" for r in caplog.records)
    assert mail.outbox == []


def test_new_hour_alerts_again(caplog):
    now = timezone.now()
    with caplog.at_level(logging.CRITICAL, logger="apps.audit.services.alerts"):
        with patch("apps.audit.services.alerts.timezone.now", return_value=now - timedelta(hours=2)):
            _failures(2)
        _failures(2)

    critical = [r for r in caplog.records if r.message == "audit_log_write_failures_started"]
    assert len(critical) == 2
    assert audit_write_failures_last_24h() == 4


def test_counter_ignores_failures_older_than_24h():
    with patch(
        "apps.audit.services.alerts.timezone.now",
        return_value=timezone.now() - timedelta(hours=25),
    ):
        _failures(5)
    _failures(1)

    assert audit_write_failures_last_24h() == 1


def test_cache_outage_still_alerts_and_never_raises(caplog):
    with patch("apps.audit.services.alerts.cache") as broken:
        broken.add.side_effect = ConnectionError("redis fora")
        broken.get_many.side_effect = ConnectionError("redis fora")
        with caplog.at_level(logging.CRITICAL, logger="apps.audit.services.alerts"):
            _failures(2)
        assert audit_write_failures_last_24h() == 0

    critical = [r for r in caplog.records if r.message == "audit_log_write_failures_started"]
    assert len(critical) == 2


@pytest.mark.django_db
def test_admin_dashboard_shows_failures_only_to_superuser():
    superuser = User.objects.create_superuser(
        email="admin-alerta@example.test",
        full_name="Admin Fictício",
        password="TestPass2026!_alerta",
    )
    staff = User.objects.create_user(
        email="staff-alerta@example.test",
        full_name="Staff Fictício",
        password="TestPass2026!_alerta",
        is_staff=True,
    )
    _failures(2)
    factory = RequestFactory()

    request = factory.get("/admin/")
    request.user = superuser
    card = dashboard_callback(request, {})["dashboard_cards"][0]
    assert card["label"] == "Falhas da auditoria (24 h)"
    assert card["value"] == 2

    request = factory.get("/admin/")
    request.user = staff
    labels = [c["label"] for c in dashboard_callback(request, {})["dashboard_cards"]]
    assert "Falhas da auditoria (24 h)" not in labels
