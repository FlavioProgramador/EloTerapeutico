"""Serializers da API v1 de organizações."""

from __future__ import annotations

from rest_framework import serializers

from apps.billing.models import Subscription
from apps.organizations.models import (
    Organization,
    OrganizationInvitation,
    OrganizationMembership,
    OrganizationSettings,
    ProfessionalProfile,
)
from apps.organizations.permissions import effective_capabilities, effective_scopes, mfa_setup_pending
from apps.scheduling.telemedicine_config import get_telemedicine_config


class OrganizationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Organization
        fields = [
            "id",
            "name",
            "slug",
            "legal_name",
            "organization_type",
            "document",
            "email",
            "phone",
            "timezone",
            "status",
            "onboarding_status",
            "onboarding_step",
            "onboarding_completed_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "slug",
            "status",
            "onboarding_status",
            "onboarding_step",
            "onboarding_completed_at",
            "created_at",
            "updated_at",
        ]


class OrganizationCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160)
    legal_name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    organization_type = serializers.ChoiceField(
        choices=Organization.Type.choices,
        default=Organization.Type.INDIVIDUAL,
    )
    document = serializers.CharField(max_length=32, required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    phone = serializers.CharField(max_length=24, required=False, allow_blank=True)
    timezone = serializers.CharField(max_length=64, default="America/Sao_Paulo")


class MembershipSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    user_name = serializers.CharField(source="user.full_name", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)

    class Meta:
        model = OrganizationMembership
        fields = [
            "id",
            "organization",
            "user_id",
            "user_name",
            "user_email",
            "role",
            "status",
            "is_default",
            "joined_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class ActiveMembershipSerializer(MembershipSerializer):
    """Vínculo da própria pessoa, com as permissões efetivas que a interface consulta."""

    capabilities = serializers.SerializerMethodField()
    scopes = serializers.SerializerMethodField()
    mfa_setup_required = serializers.SerializerMethodField()

    class Meta(MembershipSerializer.Meta):
        fields = [*MembershipSerializer.Meta.fields, "capabilities", "scopes", "mfa_setup_required"]
        read_only_fields = fields

    def get_capabilities(self, obj) -> list[str]:
        return effective_capabilities(obj)

    def get_scopes(self, obj) -> dict[str, str]:
        return effective_scopes(obj)

    def get_mfa_setup_required(self, obj) -> bool:
        return mfa_setup_pending(obj)


class MembershipCreateSerializer(serializers.Serializer):
    email = serializers.EmailField()
    role = serializers.ChoiceField(choices=OrganizationMembership.Role.choices)


class MembershipUpdateSerializer(serializers.Serializer):
    role = serializers.ChoiceField(
        choices=OrganizationMembership.Role.choices,
        required=False,
    )
    status = serializers.ChoiceField(
        choices=OrganizationMembership.Status.choices,
        required=False,
    )


class InvitationSerializer(serializers.ModelSerializer):
    invited_by_name = serializers.CharField(source="invited_by.full_name", read_only=True)

    class Meta:
        model = OrganizationInvitation
        fields = [
            "id",
            "organization",
            "email",
            "role",
            "status",
            "expires_at",
            "invited_by_name",
            "accepted_at",
            "revoked_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields


class InvitationCreateSerializer(serializers.Serializer):
    email = serializers.EmailField()
    role = serializers.ChoiceField(choices=OrganizationMembership.Role.choices)


class InvitationAcceptSerializer(serializers.Serializer):
    token = serializers.CharField(min_length=32, max_length=256)


class OrganizationSettingsSerializer(serializers.ModelSerializer):
    telemedicine_available = serializers.SerializerMethodField()
    telemedicine_unavailable_reason = serializers.SerializerMethodField()

    class Meta:
        model = OrganizationSettings
        exclude = ["organization"]
        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
            "telemedicine_available",
            "telemedicine_unavailable_reason",
            # Só o dono liga, pela rota própria da Lia (assistant/clinical-drafts/).
            "ai_clinical_drafts_enabled",
            # Só pela rota própria (organizations/<id>/security/), com auditoria.
            "require_mfa",
        ]

    def _billing_user(self):
        organization = getattr(self.instance, "organization", None)
        if organization is not None:
            membership = (
                OrganizationMembership.objects.select_related("user")
                .filter(
                    organization=organization,
                    role=OrganizationMembership.Role.OWNER,
                    status=OrganizationMembership.Status.ACTIVE,
                )
                .order_by("created_at")
                .first()
            )
            if membership:
                return membership.user

        request = self.context.get("request")
        request_user = getattr(request, "user", None)
        if request_user is not None and request_user.is_authenticated:
            return request_user
        return None

    def _telemedicine_state(self) -> tuple[bool, str]:
        config = get_telemedicine_config()
        if not config.enabled or not config.provider_configured:
            return (
                False,
                "O atendimento online ainda não está disponível para esta organização.",
            )

        user = self._billing_user()
        if user is None:
            # Em serializers de escrita sem instance o service transacional realiza
            # a validação final usando a organização e o ator autenticado.
            return True, ""

        subscription = (
            Subscription.objects.select_related("plan")
            .filter(
                user=user,
                status__in=[
                    Subscription.Status.TRIALING,
                    Subscription.Status.ACTIVE,
                    Subscription.Status.PAST_DUE,
                ],
            )
            .order_by("-created_at")
            .first()
        )
        if not (
            subscription
            and subscription.has_access
            and subscription.plan.has_telemedicine
        ):
            return False, "O plano atual não inclui atendimento online."
        return True, ""

    def get_telemedicine_available(self, obj):
        del obj
        return self._telemedicine_state()[0]

    def get_telemedicine_unavailable_reason(self, obj):
        del obj
        return self._telemedicine_state()[1]

    def validate_allow_telemedicine(self, value):
        if value:
            available, reason = self._telemedicine_state()
            if not available:
                raise serializers.ValidationError(reason)
        return value


class ProfessionalProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProfessionalProfile
        exclude = ["membership"]
        read_only_fields = ["id", "created_at", "updated_at"]


class OnboardingUpdateSerializer(serializers.Serializer):
    step = serializers.IntegerField(min_value=1, max_value=6, required=False)
    organization = OrganizationCreateSerializer(required=False)
    settings = OrganizationSettingsSerializer(required=False)
    professional_profile = ProfessionalProfileSerializer(required=False)


class OnboardingCompleteSerializer(serializers.Serializer):
    confirm = serializers.BooleanField()

    def validate_confirm(self, value):
        if value is not True:
            raise serializers.ValidationError("Confirme a conclusão do onboarding.")
        return value
