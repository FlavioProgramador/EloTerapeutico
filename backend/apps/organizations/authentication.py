"""Autenticação JWT com resolução do contexto de organização ativa."""

from __future__ import annotations

from django.conf import settings

from apps.billing.api.access.plan_gate import enforce_plan_gate
from apps.billing.authentication import SubscriptionJWTAuthentication
from apps.organizations.services.tenant_context import enforce_mfa_policy, resolve_request_organization


class TenantSubscriptionJWTAuthentication(SubscriptionJWTAuthentication):
    ACCESS_MANAGEMENT_PREFIXES = (
        *SubscriptionJWTAuthentication.ACCESS_MANAGEMENT_PREFIXES,
        "/api/v1/organizations/",
        "/api/v1/organization-invitations/",
        # Proteger a conta e confirmar o e-mail não dependem de plano em dia.
        "/api/v1/auth/mfa/",
        "/api/v1/auth/email/",
    )
    OPTIONAL_TENANT_PREFIXES = (
        "/api/v1/auth/",
        "/api/v1/billing/",
        "/api/v1/organizations/",
        "/api/v1/organization-invitations/",
        "/api/schema/",
        "/api/docs/",
        "/health/",
    )

    def authenticate(self, request):
        authenticated = super().authenticate(request)
        if authenticated is None:
            request.organization = None
            request.organization_membership = None
            return None

        user, token = authenticated
        tenant_optional = request.path.startswith(self.OPTIONAL_TENANT_PREFIXES)
        required = bool(
            getattr(settings, "TENANT_ENFORCEMENT_ENABLED", False)
            and not tenant_optional
        )
        organization, membership = resolve_request_organization(request=request, user=user, required=required)
        if not tenant_optional:
            # Conta (login, sair, TOTP), assinatura e troca de clínica seguem abertas; as
            # rotas de uma clínica específica em ``organizations/<id>/`` conferem na view.
            enforce_mfa_policy(membership)
        # Depois da política de MFA: a conta precisa estar em dia antes de falar de plano.
        enforce_plan_gate(request=request, organization=organization, user=user)
        return user, token


__all__ = ["TenantSubscriptionJWTAuthentication"]
