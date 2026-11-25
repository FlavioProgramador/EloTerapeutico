from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils.crypto import get_random_string
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.billing.models import Plan, PlanPrice, Subscription

URL = "/api/v1/billing/subscription/start-trial/"
ME_URL = "/api/v1/billing/subscription/me/"


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=True, BILLING_TRIAL_DAYS=7)
class StartTrialEndpointTests(TestCase):
    """Conta criada sem plano pode iniciar o teste gratuito depois, uma única vez."""

    def setUp(self):
        self.client = APIClient()
        self.plan = Plan.objects.create(
            name="Essencial",
            slug="essencial-start-trial",
            description="Plano de teste",
            price="49.90",
        )
        PlanPrice.objects.create(
            plan=self.plan,
            name="Essencial Mensal",
            slug="essencial-mensal-start-trial",
            total_amount="49.90",
            billing_interval=PlanPrice.BillingInterval.MONTHLY,
            billing_model=PlanPrice.BillingModel.RECURRING,
        )
        self.user = get_user_model().objects.create_user(
            email="sem.plano@example.com",
            password=f"Aa1!{get_random_string(24)}",
            full_name="Terapeuta Sem Plano",
        )
        token = RefreshToken.for_user(self.user).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")

    def test_subscription_me_reports_trial_available(self):
        response = self.client.get(ME_URL)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data["subscription"])
        self.assertTrue(response.data["trial_available"])

    def test_start_trial_creates_trialing_subscription_once(self):
        response = self.client.post(
            URL, {"plan": self.plan.slug, "billing_interval": "MONTHLY"}, format="json"
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["next"], "/onboarding")
        subscription = Subscription.objects.get(user=self.user)
        self.assertEqual(subscription.status, Subscription.Status.TRIALING)
        self.assertFalse(self.client.get(ME_URL).data["trial_available"])

        again = self.client.post(URL, {"plan": self.plan.slug}, format="json")
        self.assertEqual(again.status_code, 409)
        self.assertEqual(Subscription.objects.filter(user=self.user).count(), 1)

    def test_start_trial_rejects_unknown_plan(self):
        response = self.client.post(URL, {"plan": "nao-existe"}, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertFalse(Subscription.objects.filter(user=self.user).exists())

    def test_start_trial_requires_authentication(self):
        self.client.credentials()
        response = self.client.post(URL, {"plan": self.plan.slug}, format="json")

        self.assertIn(response.status_code, (401, 403))
