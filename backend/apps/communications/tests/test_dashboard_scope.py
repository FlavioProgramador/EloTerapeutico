"""Painel de comunicações: o terapeuta vê os próprios números; a gestão, os da clínica."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.communications.models import Communication
from apps.communications.selectors import communication_dashboard
from apps.organizations.models import OrganizationMembership

from .test_system_notifications import add_member, client_for, make_organization, make_user

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
URL = "/api/v1/communications/dashboard/"


@pytest.fixture
def clinic():
    owner = make_user("dona.painel@example.test", "Dona Fictícia")
    organization = make_organization(owner, "clinica-painel")
    OrganizationMembership.objects.filter(organization=organization, user=owner).update(role=Role.OWNER)
    therapist = make_user("terapeuta.painel@example.test", "Terapeuta Fictícia")
    add_member(organization, therapist, Role.THERAPIST, default=True)
    for author, key in ((owner, "a"), (owner, "b"), (therapist, "c")):
        message = Communication.objects.create(
            organization=organization,
            owner=author,
            channel=Communication.Channel.EMAIL,
            idempotency_key=f"painel-{key}",
            status=Communication.Status.QUEUED,
        )
        Communication.objects.filter(pk=message.pk).update(created_at=timezone.now() - timedelta(hours=1))
    return {"organization": organization, "owner": owner, "therapist": therapist}


@pytest.mark.parametrize(("who", "expected"), [("owner", 3), ("therapist", 1)])
def test_dashboard_counts_follow_the_role(clinic, who, expected):
    response = client_for(clinic[who], clinic["organization"]).get(URL)
    assert response.status_code == 200, response.content
    data = response.json()
    assert data["metrics"]["total"] == expected
    assert sum(item["total"] for item in data["by_status"]) == expected
    assert data["delivery"]["queued_waiting"] == expected


def test_dashboard_is_empty_without_active_membership(clinic):
    stranger = make_user("fora.painel@example.test", "Pessoa de Fora")
    data = communication_dashboard(stranger, organization=clinic["organization"])
    assert data["metrics"]["total"] == 0
    assert data["delivery"]["queued_waiting"] == 0


def test_dashboard_metrics_follow_the_status_counts(clinic, django_assert_max_num_queries):
    Status = Communication.Status
    Communication.objects.all().delete()
    statuses = [Status.SENT, Status.DELIVERED, Status.READ, Status.RESPONDED, Status.FAILED, Status.SCHEDULED]
    for index, status in enumerate([*statuses, Status.READ, Status.QUEUED]):
        Communication.objects.create(
            organization=clinic["organization"],
            owner=clinic["owner"],
            channel=Communication.Channel.EMAIL,
            category=Communication.Category.APPOINTMENT_CONFIRMATION,
            idempotency_key=f"situacao-{index}",
            status=status,
        )
    with django_assert_max_num_queries(9):
        metrics = communication_dashboard(clinic["owner"], organization=clinic["organization"])["metrics"]
    assert metrics == {
        "total": 8,
        "scheduled": 1,
        "delivered": 4,
        "failed": 1,
        "appointment_confirmations": 4,
        "success_rate": 62.5,
    }
