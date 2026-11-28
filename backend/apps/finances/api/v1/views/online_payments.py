"""Recebimento online: conexão da conta, link para o paciente e webhook."""

from __future__ import annotations

import logging

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event
from apps.finances.models import PaymentGatewayAccount
from apps.finances.services.online_payments import (
    connect_mercado_pago,
    disconnect,
    handle_webhook,
    issue_payment_link,
    sync_transaction,
    webhook_url,
)
from apps.organizations.permissions import has_capability
from apps.organizations.services.tenant_context import ensure_request_organization

logger = logging.getLogger(__name__)


def _as_drf(exc: DjangoValidationError) -> ValidationError:
    return ValidationError(exc.message_dict if hasattr(exc, "error_dict") else exc.messages)


class GatewayConnectSerializer(serializers.Serializer):
    access_token = serializers.CharField(required=False, allow_blank=True, max_length=200, trim_whitespace=True)
    webhook_secret = serializers.CharField(required=False, allow_blank=True, max_length=200, trim_whitespace=True)


class PaymentGatewayView(APIView):
    """Conta Mercado Pago da organização. O token nunca volta na resposta."""

    permission_classes = [IsAuthenticated]

    def _context(self, request, capability: str):
        organization, membership = ensure_request_organization(request=request, required=True)
        if not has_capability(membership, capability):
            raise PermissionDenied("Você não possui permissão para executar esta ação.")
        return organization

    def _payload(self, account: PaymentGatewayAccount | None):
        if account is None:
            return {"provider": "mercadopago", "connected": False, "account_label": "", "webhook_url": "",
                    "has_webhook_secret": False, "connected_at": None}
        return {
            "provider": account.provider,
            "connected": bool(account.is_active and account.access_token),
            "account_label": account.account_label if account.is_active else "",
            "webhook_url": webhook_url(account) if account.is_active else "",
            "has_webhook_secret": bool(account.webhook_secret),
            "connected_at": account.connected_at if account.is_active else None,
        }

    def get(self, request):
        organization = self._context(request, "finances.view")
        return Response(self._payload(PaymentGatewayAccount.objects.filter(organization=organization).first()))

    def put(self, request):
        organization = self._context(request, "organization.manage_settings")
        serializer = GatewayConnectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            account = connect_mercado_pago(
                organization=organization,
                actor=request.user,
                access_token=data.get("access_token", ""),
                webhook_secret=data.get("webhook_secret") if "webhook_secret" in data else None,
            )
        except DjangoValidationError as exc:
            raise _as_drf(exc) from exc
        record_audit_event(
            actor=request.user,
            action=AuditLog.Action.UPDATE,
            resource=account,
            organization=organization,
            metadata={"event": "payment_gateway_connected", "provider": account.provider},
        )
        return Response(self._payload(account))

    def delete(self, request):
        organization = self._context(request, "organization.manage_settings")
        disconnect(organization=organization)
        account = PaymentGatewayAccount.objects.filter(organization=organization).first()
        if account is not None:
            record_audit_event(
                actor=request.user,
                action=AuditLog.Action.UPDATE,
                resource=account,
                organization=organization,
                metadata={"event": "payment_gateway_disconnected", "provider": account.provider},
            )
        return Response(self._payload(account))


class OnlinePaymentActionsMixin:
    """Ações da cobrança: gerar link e conferir o pagamento no Mercado Pago."""

    @action(detail=True, methods=["post"], url_path="payment-link")
    def payment_link(self, request, pk=None):
        current = self.get_object()
        try:
            result = issue_payment_link(financial_transaction=current, actor=request.user)
        except DjangoValidationError as exc:
            raise _as_drf(exc) from exc
        return Response(result, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="payment-sync")
    def payment_sync(self, request, pk=None):
        current = self.get_object()
        sync_transaction(current)
        current.refresh_from_db()
        from apps.finances.api.v1.serializers import TransactionDetailSerializer

        return Response(TransactionDetailSerializer(current, context={"request": request}).data)


class MercadoPagoWebhookView(APIView):
    """Chamado pelo Mercado Pago. Responde rápido; a baixa busca o pagamento na API."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def post(self, request, webhook_key):
        body = request.data if isinstance(request.data, dict) else {}
        try:
            handle_webhook(webhook_key=webhook_key, query=request.query_params, body=body, headers=request.headers)
        except DjangoPermissionDenied:
            return Response({"detail": "Webhook inválido."}, status=status.HTTP_401_UNAUTHORIZED)
        except Exception:
            # Falha temporária ao consultar o Mercado Pago: ele tenta de novo.
            logger.warning("mercadopago_webhook_retry")
            return Response({"received": False}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response({"received": True})
