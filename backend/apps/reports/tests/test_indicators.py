"""Painel de indicadores (dados fictícios, com números conferíveis à mão)."""

from __future__ import annotations

from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.finances.models import FinancialTransaction
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment
from apps.users.models import WorkingHours

pytestmark = pytest.mark.django_db

URL = "/api/v1/reports/indicators/"
S = Appointment.Status


@pytest.fixture
def clinic():
    ana = make_user("ana.indicadores@example.test", "Ana Terapeuta")
    organization = make_organization(ana, "clinica-indicadores")
    OrganizationMembership.objects.filter(organization=organization, user=ana).update(
        role=OrganizationMembership.Role.OWNER
    )
    bia = make_user("bia.indicadores@example.test", "Bia Terapeuta")
    add_member(organization, bia, OrganizationMembership.Role.THERAPIST)
    receptionist = make_user("recepcao.indicadores@example.test", "Caio Recepção")
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST, default=True)
    # Expediente da Ana: segunda a sexta, 9h às 12h (180 min por dia).
    for weekday in range(5):
        WorkingHours.objects.create(therapist=ana, weekday=weekday, start_time=time(9), end_time=time(12))
    patients = {
        "p1": make_patient(organization, ana, cpf=""),
        "p2": make_patient(organization, ana, cpf=""),
        "p3": make_patient(organization, ana, cpf=""),
        "p4": make_patient(organization, bia, cpf=""),
    }
    return {"ana": ana, "bia": bia, "receptionist": receptionist, "organization": organization, "patients": patients}


def _session(clinic, therapist, patient, day: int, status, month=10):
    start = timezone.make_aware(datetime(2026, month, day, 10, 0))
    return Appointment.objects.create(
        organization=clinic["organization"],
        therapist=therapist,
        patient=patient,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        duration_minutes=50,
        status=status,
        session_value=Decimal("100.00"),
    )


def _paid(clinic, therapist, patient, amount, day=15):
    when = timezone.make_aware(datetime(2026, 10, day, 12, 0))
    FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=therapist,
        patient=patient,
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SESSION,
        amount=Decimal(amount),
        paid_amount=Decimal(amount),
        payment_status=FinancialTransaction.PaymentStatus.PAID,
        paid_at=when,
        due_date=when.date(),
    )


@pytest.fixture
def october(clinic):
    ana, bia, p = clinic["ana"], clinic["bia"], clinic["patients"]
    # Setembro: p1 e p2 atendidos.
    _session(clinic, ana, p["p1"], 10, S.COMPLETED, month=9)
    _session(clinic, ana, p["p2"], 11, S.COMPLETED, month=9)
    # Outubro, Ana: 3 realizadas (p1 duas vezes, p3 nova), 1 falta, 1 cancelada.
    _session(clinic, ana, p["p1"], 5, S.COMPLETED)
    _session(clinic, ana, p["p1"], 12, S.COMPLETED)
    _session(clinic, ana, p["p3"], 13, S.COMPLETED)
    _session(clinic, ana, p["p3"], 20, S.MISSED)
    _session(clinic, ana, p["p1"], 26, S.CANCELLED)
    # Outubro, Bia: 2 realizadas com p4 (nova).
    _session(clinic, bia, p["p4"], 6, S.COMPLETED)
    _session(clinic, bia, p["p4"], 13, S.COMPLETED)
    _paid(clinic, ana, p["p1"], "300.00")
    _paid(clinic, bia, p["p4"], "100.00")
    return clinic


def test_owner_sees_the_whole_clinic(october):
    data = client_for(october["ana"], october["organization"]).get(URL, {"month": "2026-10"}).json()
    kpis = data["kpis"]
    assert data["scope"] == "organization" and data["is_partial"] is False
    assert kpis["sessions_done"] == 5
    assert kpis["miss_rate"] == 16.7  # 1 falta / (5 realizadas + 1 falta)
    assert kpis["cancellation_rate"] == 14.3  # 1 / (5 + 1 + 1)
    assert kpis["patients_seen"] == 3  # p1, p3, p4
    assert kpis["new_patients"] == 2  # p3 e p4
    assert kpis["retention_rate"] == 50.0  # de p1 e p2 (setembro), só p1 voltou
    assert kpis["revenue"] == "400.00" and kpis["average_ticket"] == "200.00"
    assert data["previous"]["sessions_done"] == 2
    assert data["deltas"]["sessions_done"] == 3.0

    rows = {row["therapist"]: row for row in data["therapists"]}
    assert rows["Ana Terapeuta"]["sessions_done"] == 3 and rows["Ana Terapeuta"]["revenue"] == "300.00"
    # Ocupação da Ana: 4 sessões marcadas x 50 min / (22 dias úteis em out/2026 x 180 min).
    assert rows["Ana Terapeuta"]["occupancy_rate"] == round(200 * 100 / (22 * 180), 1)
    assert rows["Bia Terapeuta"]["occupancy_rate"] is None  # sem expediente cadastrado

    assert [point["month"] for point in data["trend"]] == [
        "2026-05",
        "2026-06",
        "2026-07",
        "2026-08",
        "2026-09",
        "2026-10",
    ]
    assert data["trend"][-1]["sessions_done"] == 5 and data["trend"][-2]["sessions_done"] == 2


def test_therapist_sees_only_own_numbers(october):
    data = client_for(october["bia"], october["organization"]).get(URL, {"month": "2026-10"}).json()
    assert data["scope"] == "own"
    assert data["kpis"]["sessions_done"] == 2
    assert data["kpis"]["revenue"] == "100.00"
    assert [row["therapist"] for row in data["therapists"]] == ["Bia Terapeuta"]


def test_access_and_validation(october):
    receptionist = client_for(october["receptionist"], october["organization"])
    assert receptionist.get(URL, {"month": "2026-10"}).status_code == 403
    owner = client_for(october["ana"], october["organization"])
    assert owner.get(URL, {"month": "2026-13"}).status_code == 400
    assert owner.get(URL).status_code == 200  # sem mês: o mês atual

    stranger = make_user("fora.indicadores@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-clinica-indicadores")
    data = client_for(stranger, other).get(URL, {"month": "2026-10"}).json()
    assert data["kpis"]["sessions_done"] == 0  # nada da outra clínica vaza
