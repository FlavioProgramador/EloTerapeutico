"""Sugestões do dia: regras, permissões por papel e isolamento entre clínicas."""

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.assistant.services.briefing import build_briefing
from apps.assistant.services.suggestions import RULES
from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db


def _suggestions(user, organization):
    membership = OrganizationMembership.objects.get(user=user, organization=organization)
    data = build_briefing(user=user, organization=organization, membership=membership)
    return {item["key"]: item for item in data["alerts"]}


def _session(clinic, *, start, status=Appointment.Status.SCHEDULED, **extra):
    fields = {"organization": clinic["organization"], "therapist": clinic["therapist"], "patient": clinic["patient"], **extra}
    return Appointment.objects.create(
        start_time=start, end_time=start + timedelta(minutes=50), session_value=Decimal("150.00"), status=status, **fields
    )


def test_every_suggestion_says_why_what_and_where(clinic):
    _session(clinic, start=timezone.now() - timedelta(days=2))
    found = _suggestions(clinic["owner"], clinic["organization"])
    assert {"unconfirmed", "unclosed", "overdue", "no_email", "no_reminders"} <= set(found)
    for item in found.values():
        assert item["title"] and item["reason"] and item["action"] and item["screen"]
        assert item["href"].startswith("/dashboard/")


def test_order_is_by_priority(clinic):
    _session(clinic, start=timezone.now() - timedelta(days=2))
    keys = list(_suggestions(clinic["owner"], clinic["organization"]))
    order = [rule.__name__ for rule in RULES]
    assert keys == sorted(keys, key=order.index)


def test_suggestions_follow_the_role(clinic):
    reception = _suggestions(clinic["reception"], clinic["organization"])
    assert "unconfirmed" in reception  # vê a agenda
    assert not {"overdue", "forms"} & set(reception)  # não vê financeiro nem respostas


def test_therapist_only_sees_own_sessions(clinic):
    colleague = User.objects.create_user(
        email="lia.colega@example.test", password="TestPassword123!", full_name="Colega Ficticia", role=User.Role.THERAPIST
    )
    OrganizationMembership.objects.create(
        organization=clinic["organization"],
        user=colleague,
        role=OrganizationMembership.Role.THERAPIST,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    assert _suggestions(colleague, clinic["organization"]) == {}


def test_another_clinic_never_enters(clinic):
    before = _suggestions(clinic["owner"], clinic["organization"])
    other = Organization.objects.create(
        name="Outra Clinica", slug="outra-clinica-lia", organization_type=Organization.Type.CLINIC, created_by=clinic["owner"]
    )
    stranger = User.objects.create_user(
        email="lia.outra@example.test", password="TestPassword123!", full_name="Outra Ficticia", role=User.Role.THERAPIST
    )
    patient = Patient.objects.create(
        organization=other, therapist=stranger, full_name="Paciente De Outra Clinica", birth_date=timezone.localdate()
    )
    _session(clinic, start=timezone.now() + timedelta(hours=3), organization=other, therapist=stranger, patient=patient)
    FinancialTransaction.objects.create(
        organization=other,
        therapist=stranger,
        patient=patient,
        transaction_type="income",
        amount=Decimal("999.00"),
        payment_status="pending",
        due_date=timezone.localdate() - timedelta(days=5),
    )
    assert _suggestions(clinic["owner"], clinic["organization"]) == before
