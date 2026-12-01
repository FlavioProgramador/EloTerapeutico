"""Plano terapêutico: acompanhamento sessão a sessão e resumo (dados fictícios)."""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.models import OrganizationMembership
from apps.records.models import Evolution, GoalProgressUpdate, TreatmentGoal

pytestmark = pytest.mark.django_db


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.plano@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-plano")
    receptionist = make_user("recepcao.plano@example.test", "Bruno Recepção")
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST, default=True)
    patient = make_patient(organization, therapist)
    goal = TreatmentGoal.objects.create(
        organization=organization,
        patient=patient,
        title="Reduzir evitação em situações sociais",
        progress=10,
        target_date=timezone.localdate() - timedelta(days=1),
        created_by=therapist,
    )
    return {
        "therapist": therapist,
        "receptionist": receptionist,
        "organization": organization,
        "patient": patient,
        "goal": goal,
    }


def _evolution(clinic, patient=None, day=None):
    return Evolution.objects.create(
        organization=clinic["organization"],
        patient=patient or clinic["patient"],
        created_by=clinic["therapist"],
        session_date=day or timezone.localdate(),
        content="Registro fictício de sessão",
    )


def test_progress_is_recorded_session_by_session(clinic):
    client = client_for(clinic["therapist"], clinic["organization"])
    goal = clinic["goal"]
    evolution = _evolution(clinic)

    first = client.post(
        f"/api/v1/records/goals/{goal.pk}/progress/",
        {"progress": 30, "note": "Foi a uma reunião de trabalho.", "recorded_on": str(timezone.localdate() - timedelta(days=7))},
        format="json",
    )
    assert first.status_code == 201, first.content
    second = client.post(
        f"/api/v1/records/goals/{goal.pk}/progress/",
        {"progress": 55, "note": "Puxou conversa no grupo.", "evolution": evolution.pk},
        format="json",
    )
    assert second.status_code == 201
    # Registro retroativo não sobrescreve o progresso mais recente.
    client.post(
        f"/api/v1/records/goals/{goal.pk}/progress/",
        {"progress": 20, "recorded_on": str(timezone.localdate() - timedelta(days=14))},
        format="json",
    )

    goal.refresh_from_db()
    assert goal.progress == 55
    assert list(goal.evolutions.values_list("pk", flat=True)) == [evolution.pk]
    history = client.get(f"/api/v1/records/goals/{goal.pk}/progress/").json()
    assert [item["progress"] for item in history] == [20, 30, 55]


def test_progress_rejects_foreign_evolution_and_future_date(clinic):
    client = client_for(clinic["therapist"], clinic["organization"])
    other_patient = make_patient(clinic["organization"], clinic["therapist"], cpf="111.444.777-35")
    foreign = _evolution(clinic, patient=other_patient)
    url = f"/api/v1/records/goals/{clinic['goal'].pk}/progress/"
    assert client.post(url, {"progress": 40, "evolution": foreign.pk}, format="json").status_code == 400
    future = str(timezone.localdate() + timedelta(days=2))
    assert client.post(url, {"progress": 40, "recorded_on": future}, format="json").status_code == 400
    assert client.post(url, {"progress": 140}, format="json").status_code == 400
    assert not GoalProgressUpdate.objects.exists()


def test_summary_shows_timeline_and_overdue_goals(clinic):
    client = client_for(clinic["therapist"], clinic["organization"])
    goal = clinic["goal"]
    for progress in (25, 60):
        client.post(f"/api/v1/records/goals/{goal.pk}/progress/", {"progress": progress}, format="json")
    TreatmentGoal.objects.create(
        organization=clinic["organization"],
        patient=clinic["patient"],
        title="Meta arquivada",
        status=TreatmentGoal.Status.ARCHIVED,
        created_by=clinic["therapist"],
    )

    data = client.get(f"/api/v1/records/patients/{clinic['patient'].pk}/plan-summary/").json()
    [item] = data["goals"]
    assert item["title"] == "Reduzir evitação em situações sociais"
    assert item["initial_progress"] == 25 and item["progress"] == 60
    assert item["is_overdue"] is True
    assert [update["progress"] for update in item["updates"]] == [25, 60]
    assert data["average_progress"] == 60


def test_plan_follows_clinical_record_access(clinic):
    url_summary = f"/api/v1/records/patients/{clinic['patient'].pk}/plan-summary/"
    url_progress = f"/api/v1/records/goals/{clinic['goal'].pk}/progress/"

    receptionist = client_for(clinic["receptionist"], clinic["organization"])
    assert receptionist.get(url_summary).status_code in {403, 404}
    assert receptionist.post(url_progress, {"progress": 50}, format="json").status_code in {403, 404}

    colleague = make_user("colega.plano@example.test", "Colega Fictícia")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    assert client_for(colleague, clinic["organization"]).get(url_summary).status_code in {403, 404}

    stranger = make_user("fora.plano@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-clinica-plano")
    assert client_for(stranger, other).post(url_progress, {"progress": 50}, format="json").status_code in {403, 404}
    assert not GoalProgressUpdate.objects.exists()
