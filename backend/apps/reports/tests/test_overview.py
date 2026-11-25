"""Visão geral do painel: isolamento por terapeuta, recorte por papel e séries."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db

ROLE = OrganizationMembership.Role
URL = "/api/v1/reports/overview/"


def _user(email: str) -> User:
    return User.objects.create_user(
        email=email,
        full_name=email.split("@")[0],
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


def _appointment(organization, therapist, patient, *, days_ago, status):
    start = timezone.now().replace(hour=12, minute=0, second=0, microsecond=0) - timedelta(days=days_ago)
    return Appointment.objects.create(
        organization=organization,
        therapist=therapist,
        patient=patient,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        status=status,
        session_value=Decimal("150.00"),
    )


@pytest.fixture
def clinic():
    owner = _user("dono.overview@example.test")
    organization = Organization.objects.create(
        name="Clinica Overview",
        slug="clinica-overview",
        organization_type=Organization.Type.CLINIC,
        created_by=owner,
    )
    _member(organization, owner, ROLE.OWNER)
    therapist = _user("terapeuta.overview@example.test")
    _member(organization, therapist, ROLE.THERAPIST)
    colleague = _user("colega.overview@example.test")
    _member(organization, colleague, ROLE.THERAPIST)
    reception = _user("recepcao.overview@example.test")
    _member(organization, reception, ROLE.RECEPTIONIST)

    own_patient = Patient.objects.create(
        organization=organization, therapist=therapist, full_name="Paciente Ficticio A"
    )
    other_patient = Patient.objects.create(
        organization=organization, therapist=colleague, full_name="Paciente Ficticio B"
    )

    _appointment(organization, therapist, own_patient, days_ago=1, status=Appointment.Status.COMPLETED)
    _appointment(organization, therapist, own_patient, days_ago=2, status=Appointment.Status.MISSED)
    _appointment(organization, colleague, other_patient, days_ago=1, status=Appointment.Status.COMPLETED)

    return {
        "organization": organization,
        "owner": owner,
        "therapist": therapist,
        "colleague": colleague,
        "reception": reception,
        "own_patient": own_patient,
        "other_patient": other_patient,
    }


def _get(clinic, user, **params):
    client = APIClient()
    # Credenciais antes da autenticação: o conftest só injeta o tenant padrão
    # quando o cabeçalho de organização ainda não foi definido.
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    client.force_authenticate(user)
    return client.get(URL, params)


def _totals(daily, field):
    return sum(day[field] for day in daily)


def test_therapist_sees_only_own_sessions(clinic):
    response = _get(clinic, clinic["therapist"], days=7)

    assert response.status_code == 200
    data = response.json()
    assert data["period"]["days"] == 7
    daily = data["agenda"]["daily"]
    assert len(daily) == 14  # período atual + anterior, dia a dia
    assert _totals(daily, "done") == 1
    assert _totals(daily, "missed") == 1
    names = {item["subject"] for item in data["activity"]}
    assert "Paciente Ficticio B" not in names


def test_owner_sees_whole_organization(clinic):
    data = _get(clinic, clinic["owner"], days=7).json()

    assert _totals(data["agenda"]["daily"], "done") == 2


def test_reception_gets_agenda_without_finances(clinic):
    FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["own_patient"],
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        amount=Decimal("150.00"),
        payment_status=FinancialTransaction.PaymentStatus.PAID,
        paid_at=timezone.now(),
    )

    data = _get(clinic, clinic["reception"]).json()

    assert data["agenda"] is not None
    assert data["finances"] is None
    assert data["plan"] is None
    assert all(item["area"] != "finances" for item in data["activity"])


def test_invalid_days_falls_back_to_thirty(clinic):
    data = _get(clinic, clinic["therapist"], days="999").json()

    assert data["period"]["days"] == 30
    assert len(data["agenda"]["daily"]) == 60


def test_pending_balance_opens_and_closes_with_payment(clinic):
    transaction = FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["own_patient"],
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        amount=Decimal("200.00"),
        payment_status=FinancialTransaction.PaymentStatus.PAID,
        payment_method=FinancialTransaction.PaymentMethod.PIX,
        paid_at=timezone.now(),
    )
    FinancialTransaction.objects.filter(pk=transaction.pk).update(created_at=timezone.now() - timedelta(days=3))
    FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["own_patient"],
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        amount=Decimal("80.00"),
        payment_status=FinancialTransaction.PaymentStatus.PENDING,
        due_date=timezone.localdate() - timedelta(days=2),
    )

    data = _get(clinic, clinic["therapist"], days=7).json()
    daily = data["finances"]["daily"]
    by_date = {day["date"]: day for day in daily}
    today = timezone.localdate()

    assert by_date[(today - timedelta(days=1)).isoformat()]["pending"] == "200.00"
    assert by_date[today.isoformat()]["pending"] == "80.00"
    assert by_date[today.isoformat()]["income"] == "200.00"
    assert data["finances"]["overdue"] == {"count": 1, "amount": "80.00"}
    assert data["finances"]["payment_methods"][0]["method"] == "pix"


def test_colleague_payments_do_not_leak(clinic):
    FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["colleague"],
        patient=clinic["other_patient"],
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        amount=Decimal("300.00"),
        payment_status=FinancialTransaction.PaymentStatus.PAID,
        paid_at=timezone.now(),
    )

    data = _get(clinic, clinic["therapist"], days=7).json()

    assert all(day["income"] == "0.00" for day in data["finances"]["daily"])
    assert data["finances"]["payment_methods"] == []


def test_appointments_report_has_weekday_occupancy_grid(clinic):
    _organization, therapist = clinic["organization"], clinic["therapist"]
    client = APIClient()
    client.force_authenticate(therapist)
    client.credentials(HTTP_X_ORGANIZATION_ID=str(_organization.pk))

    response = client.get("/api/v1/reports/appointments/", {"period": "last_30_days"})

    assert response.status_code == 200
    grid = response.json()["charts"]["weekday_hours"]
    assert len(grid) == 7 * len(response.json()["charts"]["busy_hours"])
    assert sum(cell["value"] for cell in grid) == sum(
        bucket["value"] for bucket in response.json()["charts"]["busy_hours"]
    )
    assert {cell["weekday"] for cell in grid} == set(range(7))
