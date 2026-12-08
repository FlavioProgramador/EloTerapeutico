"""A lista pública de planos mostra os limites de comunicação que o sistema aplica."""

import pytest
from rest_framework.test import APIClient

from apps.billing.models import Plan, PlanPrice
from apps.communications.models import CommunicationPlanEntitlement

pytestmark = pytest.mark.django_db


def _plan(slug, **fields):
    plan = Plan.objects.create(name=slug.title(), slug=slug, price="10.00", **fields)
    PlanPrice.objects.create(
        plan=plan,
        name=f"{slug} mensal",
        slug=f"{slug}-mensal",
        total_amount="10.00",
        billing_interval=PlanPrice.BillingInterval.MONTHLY,
        billing_model=PlanPrice.BillingModel.RECURRING,
    )
    return plan


def _listed(slug):
    response = APIClient().get("/api/v1/billing/plans/")
    assert response.status_code == 200
    return next(item for item in response.data["results"] if item["slug"] == slug)


def test_plan_lists_telemedicine_and_communication_limits():
    plan = _plan("catalogo-a", has_telemedicine=True)
    CommunicationPlanEntitlement.objects.filter(plan=plan).delete()
    CommunicationPlanEntitlement.objects.create(
        plan=plan,
        custom_templates_enabled=False,
        automations_enabled=True,
        max_email_communications_per_month=None,
        max_automations=20,
        max_custom_templates=50,
    )

    item = _listed("catalogo-a")

    assert item["features"]["telemedicine"] is True
    assert item["communications"] == {
        "enabled": True,
        "emails_per_month": None,
        "custom_templates": 0,
        "automations": 20,
        "whatsapp": False,
    }


def test_plan_without_limits_row_shows_the_defaults_without_saving():
    plan = _plan("catalogo-b")
    CommunicationPlanEntitlement.objects.filter(plan=plan).delete()

    item = _listed("catalogo-b")

    assert item["features"]["telemedicine"] is False
    assert item["communications"]["emails_per_month"] == 500
    assert item["communications"]["automations"] == 10
    assert not CommunicationPlanEntitlement.objects.filter(plan=plan).exists()


def test_disabled_communications_zero_every_limit():
    plan = _plan("catalogo-c")
    CommunicationPlanEntitlement.objects.update_or_create(plan=plan, defaults={"communications_enabled": False})

    item = _listed("catalogo-c")

    assert item["communications"]["enabled"] is False
    assert item["communications"]["emails_per_month"] == 0
    assert item["communications"]["automations"] == 0
