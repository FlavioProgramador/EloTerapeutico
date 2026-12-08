"""Resumo da semana: números certos, recorte por papel e nada clínico."""

from datetime import datetime, time, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.assistant.services.context import PatientTokens
from apps.assistant.services.tools import ToolContext, run_tool, tools_for
from apps.assistant.services.weekly import build_weekly_summary, week_start
from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment

pytestmark = pytest.mark.django_db

WEEKLY = "/api/v1/assistant/weekly/"


def _at(day, hour=10):
    return timezone.make_aware(datetime.combine(day, time(hour, 0)))


def _session(clinic, day, status, *, organization=None, therapist=None, patient=None):
    start = _at(day)
    return Appointment.objects.create(
        organization=organization or clinic["organization"],
        therapist=therapist or clinic["therapist"],
        patient=patient or clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        status=status,
        session_value=Decimal("150.00"),
    )


def _paid(clinic, day, amount):
    FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        transaction_type="income",
        amount=Decimal(amount),
        paid_amount=Decimal(amount),
        payment_status="paid",
        due_date=day,
        paid_at=_at(day, 15),
    )


def _membership(clinic, role):
    return OrganizationMembership.objects.get(user=clinic[role], organization=clinic["organization"])


@pytest.fixture
def last_week(clinic):
    """Segunda da última semana completa, com sessões e pagamentos."""

    monday = week_start(timezone.localdate()) - timedelta(days=7)
    for offset, status in ((0, "completed"), (1, "completed"), (2, "completed"), (3, "missed"), (4, "cancelled")):
        _session(clinic, monday + timedelta(days=offset), status)
    _session(clinic, monday - timedelta(days=5), "completed")
    _session(clinic, monday - timedelta(days=4), "completed")
    _paid(clinic, monday + timedelta(days=1), "300.00")
    _paid(clinic, monday - timedelta(days=3), "200.00")
    return monday


def test_counts_last_full_week_and_compares(clinic, last_week):
    data = build_weekly_summary(
        user=clinic["owner"], organization=clinic["organization"], membership=_membership(clinic, "owner")
    )

    assert data["week"]["start"] == last_week.isoformat()
    assert data["week"]["end"] == (last_week + timedelta(days=6)).isoformat()
    assert data["sessions"] == {
        "completed": 3,
        "missed": 1,
        "cancelled": 1,
        "attendance_rate": 75,
        "previous_completed": 2,
        "completed_change": 50,
    }
    assert data["finances"]["received_count"] == 1
    assert data["finances"]["received_change"] == 50
    assert "300" in data["finances"]["received"]


def test_endpoint_and_reception_scope(clinic, last_week):
    owner = APIClient()
    owner.force_authenticate(clinic["owner"])
    owner.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    response = owner.get(WEEKLY)
    assert response.status_code == 200
    assert response.data["sessions"]["completed"] == 3
    assert response.data["finances"] is not None

    # A recepção não vê financeiro (e hoje nem abre a Lia); o recorte vale no serviço.
    data = build_weekly_summary(
        user=clinic["reception"], organization=clinic["organization"], membership=_membership(clinic, "reception")
    )
    assert data["finances"] is None


def test_other_clinic_is_not_counted(clinic, last_week):
    other_owner = clinic["owner"].__class__.objects.create_user(
        email="outra.weekly@example.test", password="x-Teste-123"
    )
    other = Organization.objects.create(
        name="Outra", slug="outra-weekly", organization_type=Organization.Type.CLINIC, created_by=other_owner
    )
    other_patient = Patient.objects.create(
        organization=other, therapist=other_owner, full_name="Paciente Ficticia Outra"
    )
    _session(clinic, last_week, "completed", organization=other, therapist=other_owner, patient=other_patient)

    data = build_weekly_summary(
        user=clinic["owner"], organization=clinic["organization"], membership=_membership(clinic, "owner")
    )
    assert data["sessions"]["completed"] == 3


def test_current_week_counts_what_is_still_ahead(clinic):
    data = build_weekly_summary(
        user=clinic["owner"], organization=clinic["organization"], membership=_membership(clinic, "owner")
    )
    # A sessão da fixture é amanhã; só conta se ainda cair nesta semana.
    tomorrow = timezone.localdate() + timedelta(days=1)
    expected = 1 if week_start(tomorrow) == week_start(timezone.localdate()) else 0
    assert data["current"]["scheduled"] == expected
    assert data["current"]["unconfirmed"] == expected


def test_tool_has_no_names_and_respects_sources(clinic, last_week):
    membership = _membership(clinic, "owner")

    def ask(sources):
        ctx = ToolContext(
            user=clinic["owner"],
            organization=clinic["organization"],
            membership=membership,
            tokens=PatientTokens(),
            sources=set(sources),
        )
        return run_tool(ctx, "resumo_semanal", {}, tools_for(ctx))

    with_money = ask({"agenda", "financeiro"})
    assert "3 realizadas" in with_money and "75%" in with_money and "Recebido" in with_money
    assert "Paciente Ficticia" not in with_money

    without_money = ask({"agenda"})
    assert "3 realizadas" in without_money and "Recebido" not in without_money

    assert "indisponível" in ask({"financeiro"})
