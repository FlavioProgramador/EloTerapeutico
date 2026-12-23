"""Carência: quem atrasa a renovação continua usando o sistema por alguns dias."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.billing.models import BillingOrder, Payment, Plan, PlanPrice, Subscription
from apps.billing.services.access import SubscriptionAccessService
from apps.billing.services.entitlements import get_entitlement
from apps.organizations.models import Organization, OrganizationMembership

pytestmark = pytest.mark.django_db

Status = Subscription.Status


@pytest.fixture(autouse=True)
def _billing(settings):
    settings.BILLING_REQUIRE_SUBSCRIPTION = True
    settings.BILLING_GRACE_PERIOD_DAYS = 5


@pytest.fixture
def owner():
    return get_user_model().objects.create_user(email="dona@example.test", full_name="Dona Fictícia")


@pytest.fixture
def plan():
    return Plan.objects.create(name="Plano", slug="plano-carencia", price="49.90")


@pytest.fixture
def subscribe(owner, plan):
    """Assinatura mensal recorrente, já paga uma vez, salvo o que o teste mudar."""

    def create(*, period_end, **changes):
        fields = {
            "status": Status.ACTIVE,
            "started_at": period_end - timedelta(days=30),
            "access_starts_at": period_end - timedelta(days=30),
            "access_ends_at": period_end,
            "current_period_end": period_end,
            "gateway_subscription_id": "sub_ficticia",
            **changes,
        }
        return Subscription.objects.create(user=owner, plan=plan, **fields)

    return create


def request_status(user) -> int:
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {RefreshToken.for_user(user).access_token}")
    return client.get("/api/v1/auth/working-hours/").status_code


def test_overdue_payment_keeps_access_during_the_grace_period(owner, subscribe):
    now = timezone.now()
    SubscriptionAccessService.mark_past_due(subscribe(period_end=now + timedelta(hours=1)))

    decision = get_entitlement(owner)

    assert request_status(owner) == 200
    assert (decision.allowed, decision.code) == (True, "PAYMENT_GRACE_PERIOD")


def test_access_is_blocked_when_the_grace_period_ends(owner, subscribe):
    now = timezone.now()
    subscribe(
        period_end=now - timedelta(days=6),
        status=Status.PAST_DUE,
        grace_period_ends_at=now - timedelta(minutes=1),
    )

    assert request_status(owner) == 402
    assert get_entitlement(owner).code == "PAYMENT_PAST_DUE"


def test_renewal_not_confirmed_yet_starts_the_grace_period_at_the_period_end(owner, subscribe):
    # O aviso de atraso do Asaas chega depois do fim do período: a carência não pode esperar por ele.
    period_end = timezone.now() - timedelta(days=1)
    subscription = subscribe(period_end=period_end)

    assert request_status(owner) == 200
    subscription.refresh_from_db()
    assert subscription.status == Status.PAST_DUE
    assert subscription.grace_period_ends_at == period_end + timedelta(days=5)


def test_renewal_missing_for_longer_than_the_grace_period_is_blocked(owner, subscribe):
    subscribe(period_end=timezone.now() - timedelta(days=6))

    assert request_status(owner) == 402
    assert get_entitlement(owner).code == "PAYMENT_PAST_DUE"


@pytest.mark.parametrize(
    "changes",
    [{"cancel_at_period_end": True}, {"gateway_subscription_id": ""}],
    ids=["cancelamento agendado", "sem renovação automática"],
)
def test_period_that_will_not_renew_expires_without_grace(owner, subscribe, changes):
    subscription = subscribe(period_end=timezone.now() - timedelta(minutes=1), **changes)

    assert request_status(owner) == 402
    subscription.refresh_from_db()
    assert subscription.status == Status.EXPIRED


def test_late_renewal_payment_reactivates_the_subscription(owner, plan, subscribe):
    price = PlanPrice.objects.create(
        plan=plan,
        name="Mensal",
        slug="mensal-carencia",
        total_amount="49.90",
        billing_interval=PlanPrice.BillingInterval.MONTHLY,
        billing_model=PlanPrice.BillingModel.RECURRING,
    )
    order = BillingOrder.objects.create(
        user=owner,
        plan=plan,
        plan_price=price,
        status=BillingOrder.Status.PAID,
        billing_model=price.billing_model,
        billing_interval=price.billing_interval,
        currency="BRL",
        total_amount=price.total_amount,
        installment_count=1,
        installment_amount_estimate=price.total_amount,
        external_reference="pedido-carencia",
        idempotency_key="chave-carencia",
        gateway_subscription_id="sub_ficticia",
    )
    subscription = subscribe(period_end=timezone.now() - timedelta(days=1), billing_order=order)
    get_entitlement(owner)  # a pessoa entrou no sistema antes de o pagamento cair
    payment = Payment.objects.create(
        billing_order=order,
        subscription=subscription,
        user=owner,
        amount="49.90",
        status=Payment.Status.CONFIRMED,
        paid_at=timezone.now(),
        gateway_payment_id="pay_renovacao",
    )

    renewed = SubscriptionAccessService.activate_from_payment(subscription, payment)

    assert renewed.status == Status.ACTIVE
    assert renewed.grace_period_ends_at is None
    assert get_entitlement(owner).code == "SUBSCRIPTION_ACTIVE"


@pytest.mark.parametrize("status", [Status.PENDING, Status.TRIALING])
def test_first_payment_never_made_gives_no_grace(owner, plan, status):
    subscription = Subscription.objects.create(user=owner, plan=plan, status=status)

    SubscriptionAccessService.mark_past_due(subscription)

    assert request_status(owner) == 402


def test_grace_period_is_over_at_its_exact_end(subscribe, monkeypatch):
    now = timezone.now()
    subscription = subscribe(period_end=now, status=Status.PAST_DUE, grace_period_ends_at=now)
    monkeypatch.setattr(timezone, "now", lambda: now)

    assert subscription.in_grace_period is False


def test_repeated_overdue_notice_does_not_extend_the_grace_period(subscribe):
    first = SubscriptionAccessService.mark_past_due(subscribe(period_end=timezone.now()))

    again = SubscriptionAccessService.mark_past_due(first)

    assert again.grace_period_ends_at == first.grace_period_ends_at


def test_late_overdue_notice_counts_the_grace_from_the_period_end(owner, subscribe):
    # O Asaas pode entregar ou repetir o aviso dias depois do vencimento.
    period_end = timezone.now() - timedelta(days=6)

    late = SubscriptionAccessService.mark_past_due(subscribe(period_end=period_end))

    assert late.grace_period_ends_at == period_end + timedelta(days=5)
    assert request_status(owner) == 402


def test_overdue_installment_does_not_stretch_the_grace_to_the_end_of_the_year(subscribe):
    now = timezone.now()

    overdue = SubscriptionAccessService.mark_past_due(subscribe(period_end=now + timedelta(days=300)))

    assert overdue.grace_period_ends_at < now + timedelta(days=6)


def test_new_overdue_invoice_does_not_reopen_a_suspended_subscription(owner, subscribe):
    now = timezone.now()
    suspended = subscribe(period_end=now - timedelta(days=30), status=Status.SUSPENDED, suspended_at=now)

    SubscriptionAccessService.mark_past_due(suspended)

    suspended.refresh_from_db()
    assert suspended.status == Status.SUSPENDED
    assert request_status(owner) == 402


def test_scheduled_cancellation_with_overdue_invoice_keeps_only_the_paid_period(subscribe):
    period_end = timezone.now() + timedelta(days=2)
    subscription = subscribe(period_end=period_end, cancel_at_period_end=True)

    assert SubscriptionAccessService.mark_past_due(subscription).grace_period_ends_at == period_end


def test_team_keeps_access_while_the_owner_is_in_the_grace_period(owner, subscribe):
    subscribe(period_end=timezone.now() - timedelta(days=1))
    clinic = Organization.objects.create(
        name="Clínica Fictícia", slug="clinica-carencia", organization_type="clinic", created_by=owner
    )
    member = get_user_model().objects.create_user(email="equipe@example.test", full_name="Equipe Fictícia")
    for user, role in ((owner, "owner"), (member, "receptionist")):
        OrganizationMembership.objects.create(organization=clinic, user=user, role=role, status="active")

    assert get_entitlement(member).code == "TEAM_ACCESS"


def test_subscription_reports_access_only_inside_the_grace_period(subscribe):
    now = timezone.now()
    subscription = subscribe(
        period_end=now - timedelta(days=1),
        status=Status.PAST_DUE,
        grace_period_ends_at=now + timedelta(days=4),
    )
    assert subscription.has_access is True

    subscription.grace_period_ends_at = now - timedelta(minutes=1)
    assert subscription.has_access is False
