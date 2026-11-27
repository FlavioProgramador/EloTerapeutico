from __future__ import annotations

import logging

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.billing.api.public.serializers import PlanRegistrationSerializer
from apps.billing.api.v1.serializers import (
    PlanPriceSerializer,
    PlanSerializer,
    SubscriptionSerializer,
)
from apps.billing.models import Subscription
from apps.billing.services.trials import start_trial
from apps.users.api.serializers import (
    RegisterSerializer,
    SocialRegisterSerializer,
    UserProfileSerializer,
)
from apps.users.services.email_verification import mark_verified as mark_email_verified
from apps.users.services.sessions import issue_token_pair
from apps.users.services.social_auth import attach_signup_identity

logger = logging.getLogger(__name__)


def _validation_error_response(errors) -> Response:
    """Mantém o envelope seguro e compatibilidade com formulários por campo."""

    details = dict(errors)
    return Response(
        {
            **details,
            "error": {
                "code": "REGISTRATION_VALIDATION_ERROR",
                "message": "Revise os dados informados para criar a conta.",
                "details": details,
            },
        },
        status=status.HTTP_400_BAD_REQUEST,
    )


def _send_account_created_email(user, *, trial_started: bool) -> None:
    subject = (
        "Seu teste gratuito no Elo Terapêutico começou"
        if trial_started
        else "Sua conta no Elo Terapêutico foi criada"
    )
    message = (
        f"Olá, {user.full_name}.\n\n"
        + (
            "Seu teste gratuito de 7 dias foi iniciado. Complete a "
            "configuração inicial para acessar o sistema."
            if trial_started
            else "Sua conta foi criada. Escolha um plano ou conclua o "
            "pagamento para liberar as ferramentas."
        )
    )
    try:
        send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [user.email],
            fail_silently=False,
        )
    except Exception as exc:  # pragma: no cover - falha de e-mail não desfaz cadastro
        logger.warning(
            "billing_registration_email_failed",
            extra={
                "user_id": user.pk,
                "error_type": exc.__class__.__name__,
            },
        )


def _enqueue_email_confirmation(user_id: int) -> None:
    from apps.users.tasks import send_email_confirmation

    try:
        send_email_confirmation.apply_async(args=[user_id])
    except Exception as exc:  # broker fora do ar: envia aqui mesmo
        logger.warning("email_confirmation_enqueue_failed", extra={"exception_type": exc.__class__.__name__})
        send_email_confirmation(user_id)


class PlanRegistrationView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[type] = []
    serializer_class = PlanRegistrationSerializer

    @transaction.atomic
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return _validation_error_response(serializer.errors)
        data = serializer.validated_data
        plan_price = data.get("plan_price")

        social_identity = data.get("social_identity")
        user_payload = {
            "email": data["email"],
            "full_name": data["full_name"],
            "crp_number": data.get("crp_number") or data.get("crp", ""),
            "specialty": data.get("specialty", ""),
            "phone": data.get("phone", ""),
        }
        if social_identity:
            # Conta criada pelo Google/Microsoft: sem senha local até a pessoa
            # definir uma em "Esqueci minha senha".
            user_serializer = SocialRegisterSerializer(data=user_payload)
        else:
            user_serializer = RegisterSerializer(
                data={
                    **user_payload,
                    "password": data["password"],
                    "password_confirm": data["password_confirm"],
                }
            )
        if not user_serializer.is_valid():
            return _validation_error_response(user_serializer.errors)
        user = user_serializer.save()
        if social_identity:
            attach_signup_identity(user, social_identity, request=request)
            # O provedor já confirmou o e-mail.
            mark_email_verified(user)
        elif data.get("invitation") is None:
            transaction.on_commit(lambda: _enqueue_email_confirmation(user.pk))

        accepted_at = timezone.now()
        user.terms_accepted_at = accepted_at
        user.privacy_accepted_at = accepted_at
        user.save(update_fields=["terms_accepted_at", "privacy_accepted_at"])

        invitation = data.get("invitation")
        if invitation is not None:
            return self._join_team(request, user=user, raw_token=data["invitation_token"], invitation=invitation)

        subscription = None
        next_url = "/planos"
        if plan_price and data["access_mode"] == "TRIAL":
            try:
                subscription = start_trial(user=user, plan_price=plan_price)
            except DjangoValidationError as exc:
                transaction.set_rollback(True)
                return _validation_error_response(
                    {"access_mode": list(exc.messages)}
                )
            next_url = "/onboarding"
        elif plan_price:
            subscription = Subscription.objects.create(
                user=user,
                plan=plan_price.plan,
                status=Subscription.Status.PENDING,
                metadata={
                    "selected_plan_price_id": plan_price.pk,
                    "selected_plan_price_slug": plan_price.slug,
                    "registration_mode": "PAID",
                    "awaiting_checkout": True,
                },
            )
            next_url = (
                f"/checkout?plan={plan_price.plan.slug}"
                f"&price={plan_price.slug}"
                f"&billing_cycle={plan_price.billing_interval}"
            )

        transaction.on_commit(
            lambda: _send_account_created_email(
                user,
                trial_started=bool(
                    subscription
                    and subscription.status == Subscription.Status.TRIALING
                ),
            )
        )

        tokens = issue_token_pair(user=user, request=request)
        return Response(
            {
                "message": "Cadastro realizado com sucesso.",
                "tokens": tokens,
                "user": UserProfileSerializer(user).data,
                "access_mode": data["access_mode"],
                "selected_plan": (
                    PlanSerializer(plan_price.plan).data if plan_price else None
                ),
                "selected_plan_price": (
                    PlanPriceSerializer(plan_price).data if plan_price else None
                ),
                "subscription": (
                    SubscriptionSerializer(subscription).data
                    if subscription
                    else None
                ),
                "next": next_url,
            },
            status=status.HTTP_201_CREATED,
        )

    def _join_team(self, request, *, user, raw_token: str, invitation):
        """Conta nova de convidado: entra na equipe sem plano nem onboarding de terapeuta."""

        from apps.organizations.models import OrganizationMembership
        from apps.organizations.services.invitations import accept_invitation
        from apps.users.models import User

        # Quem abriu o link do e-mail provou que o endereço é seu.
        mark_email_verified(user)
        if invitation.role == OrganizationMembership.Role.RECEPTIONIST:
            user.role = User.Role.SECRETARY
            user.save(update_fields=["role"])
        membership = accept_invitation(actor=user, raw_token=raw_token, request=request)
        tokens = issue_token_pair(user=user, request=request)
        return Response(
            {
                "message": f"Conta criada. Você agora faz parte de {membership.organization.name}.",
                "tokens": tokens,
                "user": UserProfileSerializer(user).data,
                "access_mode": "TEAM",
                "selected_plan": None,
                "selected_plan_price": None,
                "subscription": None,
                "organization": {
                    "id": str(membership.organization_id),
                    "name": membership.organization.name,
                },
                "next": "/dashboard",
            },
            status=status.HTTP_201_CREATED,
        )
