from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.billing.api.v1.serializers import (
    ChangePlanSerializer,
    CreateSubscriptionSerializer,
    SubscriptionSerializer,
)
from apps.billing.models import Subscription
from apps.billing.services.entitlements import is_onboarding_required
from apps.billing.services.gateways.base import GatewayError
from apps.billing.services.subscriptions import (
    cancel_subscription,
    change_plan,
    create_subscription_for_user,
    get_current_subscription,
    resume_subscription_cancellation,
    schedule_subscription_cancellation,
)
from apps.billing.services.trials import (
    TrialUnavailable,
    start_trial_for_plan,
    trial_available,
)

from .common import gateway_error_response, validation_error_response


class CurrentSubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        subscription = get_current_subscription(request.user)
        return Response(
            {
                "subscription": (
                    SubscriptionSerializer(subscription).data
                    if subscription
                    else None
                ),
                "trial_available": trial_available(request.user),
            }
        )


class StartTrialView(APIView):
    """Inicia o teste gratuito para quem criou a conta sem escolher plano."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        plan_slug = str(request.data.get("plan") or "").strip()
        interval = str(request.data.get("billing_interval") or "MONTHLY").upper()
        if not plan_slug:
            return validation_error_response()

        current = get_current_subscription(request.user)
        if current and current.status in (
            Subscription.Status.ACTIVE,
            Subscription.Status.TRIALING,
        ):
            return Response(
                {"detail": "Sua conta já tem um plano ativo."},
                status=status.HTTP_409_CONFLICT,
            )

        try:
            subscription = start_trial_for_plan(
                user=request.user, plan_slug=plan_slug, billing_interval=interval
            )
        except TrialUnavailable as exc:
            return Response({"detail": exc.messages[0]}, status=status.HTTP_400_BAD_REQUEST)
        except DjangoValidationError:
            return Response(
                {"detail": "O teste gratuito desta conta já foi utilizado."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(
            {
                "subscription": SubscriptionSerializer(subscription).data,
                "next": "/onboarding" if is_onboarding_required(request.user) else "/dashboard",
            },
            status=status.HTTP_201_CREATED,
        )


class CreateSubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = CreateSubscriptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            subscription = create_subscription_for_user(
                request.user,
                serializer.validated_data["plan"],
            )
        except DjangoValidationError:
            return validation_error_response()
        except GatewayError:
            return gateway_error_response("subscription_create")
        return Response(
            SubscriptionSerializer(subscription).data,
            status=status.HTTP_201_CREATED,
        )


class CancelSubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            subscription = cancel_subscription(request.user)
        except DjangoValidationError:
            return validation_error_response()
        except GatewayError:
            return gateway_error_response("subscription_cancel")
        return Response(SubscriptionSerializer(subscription).data)


class ScheduleCancellationView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            subscription = schedule_subscription_cancellation(request.user)
        except DjangoValidationError:
            return validation_error_response()
        return Response(SubscriptionSerializer(subscription).data)


class ResumeSubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            subscription = resume_subscription_cancellation(request.user)
        except DjangoValidationError:
            return validation_error_response()
        return Response(SubscriptionSerializer(subscription).data)


class ChangePlanView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePlanSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            subscription = change_plan(
                request.user,
                serializer.validated_data["plan"],
            )
        except DjangoValidationError:
            return validation_error_response()
        return Response(
            {
                "subscription": SubscriptionSerializer(subscription).data,
                "detail": (
                    "Troca registrada. Conclua o checkout do novo preço "
                    "para efetivar a alteração."
                ),
            },
            status=status.HTTP_202_ACCEPTED,
        )
