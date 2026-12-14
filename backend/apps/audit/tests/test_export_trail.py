"""Exportar dados da clínica deixa rastro, sem levar conteúdo para o registro."""

from __future__ import annotations

import pytest

from apps.audit.models import AuditLog
from apps.communications.tests.test_system_notifications import (
    client_for,
    make_organization,
    make_patient,
    make_user,
)

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize(
    "url",
    [
        "/api/v1/reports/export/?type=appointments&format=csv",
        "/api/v1/reports/export/?type=patients&format=pdf",
        "/api/v1/finances/export/",
    ],
)
def test_export_is_audited(url, django_capture_on_commit_callbacks):
    therapist = make_user("exporta@example.test")
    organization = make_organization(therapist, "clinica-exporta")
    patient = make_patient(organization, therapist)
    with django_capture_on_commit_callbacks(execute=True):
        response = client_for(therapist, organization).get(url)
    assert response.status_code == 200
    event = AuditLog.objects.get(action=AuditLog.Action.EXPORT)
    assert event.user == therapist and event.organization == organization
    assert patient.full_name not in event.object_repr


def test_refused_export_is_not_audited(django_capture_on_commit_callbacks):
    therapist = make_user("exporta.erro@example.test")
    organization = make_organization(therapist, "clinica-exporta-erro")
    with django_capture_on_commit_callbacks(execute=True):
        response = client_for(therapist, organization).get("/api/v1/reports/export/?type=inexistente")
    assert response.status_code == 400
    assert not AuditLog.objects.filter(action=AuditLog.Action.EXPORT).exists()
