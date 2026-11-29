"""Exportação do relatório em PDF: conteúdo real, formatação pt-BR e recorte de tenant."""

import re
import zlib
from datetime import datetime, timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.reports.services.export_document import Branding, build_export_document
from apps.reports.services.export_format import (
    format_currency,
    format_date,
    format_percent,
    format_time,
)
from apps.reports.services.pdf_report import render_report_pdf
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db

ROLE = OrganizationMembership.Role
URL = "/api/v1/reports/export/"
REPORT_TITLES = {
    "appointments": "Relatório de atendimentos",
    "patients": "Relatório de pacientes",
    "financial": "Relatório financeiro",
    "online-scheduling": "Relatório de agendamento online",
}


def pdf_text(content: bytes) -> str:
    """Texto dos fluxos de página (o fpdf2 comprime com Flate e escreve Latin-1).

    O fluxo é lido inteiro até ``endstream``: cortar o ``\\r`` final na regex
    quebrava o zlib quando o último byte comprimido era justamente ``\\r``.
    ``decompressobj`` ignora o fim de linha que sobra depois dos dados.
    """

    chunks = []
    for match in re.finditer(rb"stream\r?\n(.*?)endstream", content, re.S):
        raw = match.group(1)
        try:
            chunks.append(zlib.decompressobj().decompress(raw))
        except zlib.error:
            chunks.append(raw)
    return b"\n".join(chunks).decode("latin-1")


def page_count(content: bytes) -> int:
    return len(re.findall(rb"/Type /Page\b", content))


def _user(email: str) -> User:
    return User.objects.create_user(
        email=email,
        full_name=email.split("@")[0].replace(".", " ").title(),
        password="TestPassword123!",
        role=User.Role.THERAPIST,
    )


def _member(organization, user, role):
    OrganizationMembership.objects.create(
        organization=organization,
        user=user,
        role=role,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )


def _appointment(organization, therapist, patient, *, days_ago, status, value="150.00"):
    # Hora local: depois das 21h o dia em UTC já é outro e o período do relatório usa a data local.
    start = timezone.localtime().replace(hour=13, minute=0, second=0, microsecond=0) - timedelta(days=days_ago)
    return Appointment.objects.create(
        organization=organization,
        therapist=therapist,
        patient=patient,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        status=status,
        session_value=Decimal(value),
    )


@pytest.fixture
def clinic():
    owner = _user("dono.pdf@example.test")
    organization = Organization.objects.create(
        name="Clinica PDF Ficticia",
        slug="clinica-pdf-ficticia",
        organization_type=Organization.Type.CLINIC,
        created_by=owner,
    )
    _member(organization, owner, ROLE.OWNER)
    therapist = _user("terapeuta.pdf@example.test")
    _member(organization, therapist, ROLE.THERAPIST)
    colleague = _user("colega.pdf@example.test")
    _member(organization, colleague, ROLE.THERAPIST)

    own_patient = Patient.objects.create(
        organization=organization, therapist=therapist, full_name="Paciente Proprio Ficticio"
    )
    colleague_patient = Patient.objects.create(
        organization=organization, therapist=colleague, full_name="Paciente Colega Ficticio"
    )
    _appointment(organization, therapist, own_patient, days_ago=0, status=Appointment.Status.COMPLETED)
    _appointment(organization, colleague, colleague_patient, days_ago=0, status=Appointment.Status.COMPLETED)

    # Outro consultório, com dados que nunca podem aparecer no PDF desta clínica.
    stranger = _user("estranho.pdf@example.test")
    other_org = Organization.objects.create(
        name="Outra Clinica",
        slug="outra-clinica-pdf",
        organization_type=Organization.Type.CLINIC,
        created_by=stranger,
    )
    _member(other_org, stranger, ROLE.OWNER)
    stranger_patient = Patient.objects.create(
        organization=other_org, therapist=stranger, full_name="Paciente Outra Clinica"
    )
    _appointment(other_org, stranger, stranger_patient, days_ago=0, status=Appointment.Status.COMPLETED)

    FinancialTransaction.objects.create(
        organization=organization,
        therapist=owner,
        patient=own_patient,
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SESSION,
        amount=Decimal("1234.56"),
        paid_amount=Decimal("1234.56"),
        payment_status=FinancialTransaction.PaymentStatus.PAID,
        description="Sessao ficticia",
    )
    return {
        "organization": organization,
        "owner": owner,
        "therapist": therapist,
        "own_patient": own_patient,
        "colleague_patient": colleague_patient,
        "stranger_patient": stranger_patient,
    }


def _export(clinic, user, report_type, **params):
    client = APIClient()
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    client.force_authenticate(user)
    return client.get(URL, {"type": report_type, "format": "pdf", **params})


@pytest.mark.parametrize("report_type", list(REPORT_TITLES))
def test_pdf_has_pages_title_and_footer(clinic, report_type):
    response = _export(clinic, clinic["owner"], report_type)

    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf"
    assert response["Cache-Control"].startswith("private")
    assert response.content.startswith(b"%PDF")
    assert page_count(response.content) >= 1
    text = pdf_text(response.content)
    assert REPORT_TITLES[report_type] in text
    assert "Clinica PDF Ficticia" in text
    assert "Página 1 de" in text
    assert "LGPD" in text


def test_owner_pdf_lists_whole_clinic_but_not_other_tenant(clinic):
    text = pdf_text(_export(clinic, clinic["owner"], "appointments").content)

    assert "Paciente Proprio Ficticio" in text
    assert "Paciente Colega Ficticio" in text
    assert "Paciente Outra Clinica" not in text


def test_therapist_pdf_lists_only_own_sessions(clinic):
    response = _export(clinic, clinic["therapist"], "appointments")

    assert response.status_code == 200
    text = pdf_text(response.content)
    assert "Paciente Proprio Ficticio" in text
    assert "Paciente Colega Ficticio" not in text
    assert "Paciente Outra Clinica" not in text


def test_financial_pdf_keeps_transactions_and_brazilian_money(clinic):
    # ``type=financial`` é o tipo de relatório; não pode virar filtro de lançamento.
    text = pdf_text(_export(clinic, clinic["owner"], "financial").content)

    assert "Sessao ficticia" in text
    assert "R$ 1.234,56" in text
    assert "Nenhum registro no período." not in text


def test_pdf_truncates_long_tables_with_note(clinic):
    for days_ago in range(1, 4):
        _appointment(
            clinic["organization"],
            clinic["therapist"],
            clinic["own_patient"],
            days_ago=days_ago,
            status=Appointment.Status.SCHEDULED,
        )
    with patch("apps.reports.views.exports.PDF_ROW_LIMIT", 2):
        text = pdf_text(_export(clinic, clinic["owner"], "appointments", period="last_30_days").content)

    assert "Mostrando os 2 registros mais recentes de 5" in text


def test_pdf_reports_unavailable_engine(clinic):
    with patch("apps.reports.services.pdf_report.FPDF_AVAILABLE", False):
        response = _export(clinic, clinic["owner"], "patients")

    assert response.status_code == 503
    assert "CSV" in response.json()["detail"]


def test_csv_export_is_not_limited_to_screen_page(clinic):
    for days_ago in range(1, 30):
        _appointment(
            clinic["organization"],
            clinic["therapist"],
            clinic["own_patient"],
            days_ago=days_ago,
            status=Appointment.Status.SCHEDULED,
        )
    client = APIClient()
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    client.force_authenticate(clinic["owner"])
    response = client.get(
        URL,
        {"type": "appointments", "format": "csv", "period": "last_30_days", "page_size": 25},
    )

    assert response.status_code == 200
    lines = response.content.decode("utf-8-sig").strip().splitlines()
    assert len(lines) - 1 == 31  # 29 novas + 2 de hoje, não só as 25 da tela


def test_renderer_survives_characters_outside_latin1():
    document = build_export_document(
        "appointments",
        {
            "period": {"start_date": "2026-11-01", "end_date": "2026-11-30"},
            "kpis": {"total": 1, "attendance_rate": 100, "cancellation_rate": 0, "miss_rate": 0},
            "charts": {"status_distribution": [{"key": "completed", "label": "Realizada", "value": 1}]},
            "table": {
                "count": 1,
                "results": [
                    {
                        "date": "2026-11-26",
                        "start_time": "2026-11-26T09:00:00-03:00",
                        "patient": "Paciente “Teste” 🙂",
                        "professional": "Profissional",
                        "status_display": "Realizada",
                        "room": "Sala 1",
                        "insurance": "Particular",
                        "amount": 150.0,
                    }
                ],
            },
        },
        branding=Branding(name="Consultório Fictício", issuer="Profissional Fictício"),
        generated_at=datetime(2026, 11, 26, 9, 30),
    )

    content = render_report_pdf(document)

    text = pdf_text(content)
    assert 'Paciente "Teste" ?' in text
    assert "26/11/2026 às 09:30" in text
    assert "01/11/2026 a 30/11/2026" in text


def test_brazilian_formatting_helpers():
    assert format_currency(1234.5) == "R$ 1.234,50"
    assert format_currency(-50) == "-R$ 50,00"
    assert format_currency(None) == "R$ 0,00"
    assert format_percent(12.345) == "12,3%"
    assert format_percent(100) == "100%"
    assert format_date("2026-11-26") == "26/11/2026"
    assert format_date("2026-11-26T15:00:00-03:00") == "26/11/2026"
    assert format_date(None) == "-"
    assert format_time("2026-11-26T15:05:00-03:00") == "15:05"
