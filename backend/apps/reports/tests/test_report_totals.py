"""Os totais dos relatórios saem do banco, sem carregar cada paciente e cada sessão."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.communications.tests.test_system_notifications import make_organization, make_user
from apps.finances.models import FinancialTransaction
from apps.patients.models import Patient
from apps.patients.models.mixins import age_on
from apps.reports.services.appointment_reports import appointments_report
from apps.reports.services.financial_reports import financial_report
from apps.reports.services.patient_reports import patients_report
from apps.scheduling.models import Appointment

pytestmark = pytest.mark.django_db


@pytest.fixture
def clinic():
    user = make_user("relatorios@example.test", "Ana Relatórios")
    organization = make_organization(user, "relatorios")
    today = timezone.localdate()

    def patient(name, **extra):
        return Patient.objects.create(organization=organization, therapist=user, full_name=name, **extra)

    people = [
        patient("Paciente Particular", birth_date=today.replace(day=1) - timedelta(days=365 * 30 + 60)),
        patient("Paciente Convênio", payer_type="insurance", insurance_name="Plano A", social_name="Nome Social"),
        patient("Paciente Sem Nome do Plano", payer_type="insurance"),
    ]
    start = timezone.localtime().replace(hour=9, minute=0, second=0, microsecond=0) - timedelta(days=1)
    for index in range(6):
        Appointment.objects.create(
            organization=organization,
            patient=people[index % 3],
            therapist=user,
            start_time=start + timedelta(hours=index),
            end_time=start + timedelta(hours=index, minutes=50),
            session_value=100,
        )
    for person, amount, paid, days in (
        (people[0], 100, 0, 5),
        (people[1], 200, 50, 20),
        (people[1], 30, 0, 3),
        (None, 10, 0, 2),
    ):
        FinancialTransaction.objects.create(
            organization=organization,
            therapist=user,
            patient=person,
            transaction_type="income",
            category="session",
            amount=Decimal(amount),
            paid_amount=Decimal(paid),
            payment_status="partial" if paid else "pending",
            due_date=today - timedelta(days=days),
        )
    period = {
        "start_date": (today - timedelta(days=60)).isoformat(),
        "end_date": today.isoformat(),
    }
    return user, organization, period


def values(rows):
    return {row["label"]: row["value"] for row in rows if row["value"]}


def test_appointments_by_insurance_and_hour(clinic):
    user, organization, period = clinic
    charts = appointments_report(user, period, organization=organization)["charts"]

    assert values(charts["by_insurance"]) == {"Particular": 2, "Plano A": 2, "Sem convenio": 2}
    # Sessões às 9h, 10h, 11h, 12h, 13h e 14h.
    assert values(charts["busy_hours"]) == {"08h-10h": 1, "10h-12h": 2, "12h-14h": 2, "14h-16h": 1}
    assert sum(cell["value"] for cell in charts["weekday_hours"]) == 6


def test_financial_groups_by_patient_and_insurance(clinic):
    user, organization, period = clinic
    report = financial_report(user, period, organization=organization)

    assert report["delinquency_by_patient"] == [
        {"patient": "Nome Social", "value": 180.0, "titles": 2, "days_overdue": 20},
        {"patient": "Paciente Particular", "value": 100.0, "titles": 1, "days_overdue": 5},
        {"patient": "Sem paciente", "value": 10.0, "titles": 1, "days_overdue": 2},
    ]
    assert values(report["revenue_by_insurance"]) == {"Particular": 100.0, "Plano A": 230.0, "Sem convenio": 10.0}


def test_patients_by_age(clinic):
    user, organization, period = clinic
    charts = patients_report(user, period, organization=organization)["charts"]
    assert values(charts["age_distribution"]) == {"26-35": 1, "Sem data": 2}


def test_age_turns_on_the_birthday():
    born = date(2000, 5, 10)
    assert [age_on(born, date(2026, 5, day)) for day in (9, 10)] == [25, 26]
    assert age_on(None, date(2026, 5, 10)) is None


@pytest.mark.parametrize("report", [appointments_report, financial_report, patients_report])
def test_reports_load_only_the_page_rows(clinic, monkeypatch, report):
    """Com uma linha por página, o relatório não pode carregar todos os pacientes."""

    user, organization, period = clinic
    loaded = []
    original = Patient.from_db.__func__

    def counting(cls, *args, **kwargs):
        loaded.append(1)
        return original(cls, *args, **kwargs)

    monkeypatch.setattr(Patient, "from_db", classmethod(counting))
    report(user, period, organization=organization, table_limit=1)
    assert len(loaded) <= 1
