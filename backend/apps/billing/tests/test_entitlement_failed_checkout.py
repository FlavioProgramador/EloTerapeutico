"""Mensagem de acesso quando a cobrança inicial nem chegou a ser criada."""

import pytest
from django.utils import timezone

from apps.billing.models import Plan, Subscription
from apps.billing.services.entitlements import get_entitlement
from apps.users.models import User


@pytest.fixture
def user_and_plan(db):
    user = User.objects.create_user(
        email="assinatura-falhou@example.test",
        full_name="Terapeuta Ficticio",
        password="TestPassword123!",
        role=User.Role.THERAPIST,
    )
    plan = Plan.objects.create(
        name="Plano Teste", slug="plano-teste-falha", description="", price="49.90"
    )
    return user, plan


@pytest.mark.django_db
def test_failed_initial_checkout_is_not_reported_as_cancellation(user_and_plan):
    user, plan = user_and_plan
    Subscription.objects.create(
        user=user,
        plan=plan,
        status=Subscription.Status.CANCELED,
        canceled_at=timezone.now(),
        metadata={"provisioning_status": "FAILED", "provisioning_error_code": "GatewayError"},
    )
    decision = get_entitlement(user)
    assert decision.allowed is False
    assert "Não foi possível gerar a cobrança" in decision.message
    assert "cancelada" not in decision.message


@pytest.mark.django_db
def test_real_cancellation_keeps_cancellation_message(user_and_plan):
    user, plan = user_and_plan
    Subscription.objects.create(
        user=user,
        plan=plan,
        status=Subscription.Status.CANCELED,
        started_at=timezone.now(),
        canceled_at=timezone.now(),
    )
    assert "foi cancelada" in get_entitlement(user).message
