"""API dos repasses: mês, fechamentos, regras e geração automática."""

from __future__ import annotations

from typing import Any, cast

from django.core.exceptions import ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.finances.api.v1.serializers.payouts import (
    PayoutClosingSerializer,
    PayoutConfirmSerializer,
    PayoutGenerateSerializer,
    PayoutItemSerializer,
    PayoutMonthSerializer,
    PayoutRuleSerializer,
    PayoutSettingsSerializer,
)
from apps.finances.selectors import payouts as selectors
from apps.finances.services import payouts as service
from apps.organizations.api.v1.clinic_views import can_manage_bank
from apps.organizations.permissions import has_capability
from apps.organizations.services.tenant_context import ensure_request_organization


class PayoutPermission(BasePermission):
    """Ver exige ``finances.view``; gerar e confirmar, gestão financeira (nunca o terapeuta da equipe)."""

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        _, membership = ensure_request_organization(request=request, required=True)
        if request.method in {"GET", "HEAD", "OPTIONS"}:
            return has_capability(membership, "finances.view")
        return can_manage_bank(membership)


def _raise(exc: DjangoValidationError) -> ValidationError:
    if hasattr(exc, "error_dict"):
        return ValidationError(exc.message_dict)
    return ValidationError({"detail": exc.messages[0]})


class PayoutView(APIView):
    permission_classes = [PayoutPermission]

    @property
    def tenant(self) -> tuple[Any, Any]:
        request = cast(Any, self.request)
        return request.organization, request.organization_membership

    def closing(self, pk: int):
        organization, membership = self.tenant
        return get_object_or_404(selectors.closings_for(organization=organization, membership=membership), pk=pk)

    def detail_response(self, pk: int) -> Response:
        closing = self.closing(pk)
        _, membership = self.tenant
        manage = can_manage_bank(membership)
        return Response(
            {
                **PayoutClosingSerializer(closing).data,
                "items": PayoutItemSerializer(selectors.closing_items(closing), many=True).data,
                "outdated": service.outdated_items(closing) if manage and closing.status == "draft" else 0,
                "can_reopen": manage and service.can_reopen(closing),
            }
        )


@extend_schema(tags=["finances"], parameters=[PayoutMonthSerializer], responses=PayoutClosingSerializer(many=True))
class PayoutMonthView(PayoutView):
    """Tudo o que a tela do mês precisa: a fechar, avisos e fechamentos."""

    def get(self, request):
        query = PayoutMonthSerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        month = query.validated_data["month"]
        organization, membership = self.tenant
        own = selectors.is_own_only(membership)
        closings = selectors.closings_for(organization=organization, membership=membership).filter(month=month)
        data: dict[str, Any] = {
            "month": query.data["month"],
            "can_manage": can_manage_bank(membership),
            "own_only": own,
            "closings": PayoutClosingSerializer(closings, many=True).data,
            "open": [],
            "without_rule": 0,
            "without_value": 0,
            "has_rules": True,
        }
        if not own:
            preview = service.preview_month(organization=organization, month=month)
            data["open"] = sorted(
                (
                    {
                        "therapist": pk,
                        "therapist_name": preview.therapists[pk].full_name,
                        "sessions": len(rows),
                        "base": str(sum(row[0].session_value for row in rows)),
                        "amount": str(sum(row[2] for row in rows)),
                    }
                    for pk, rows in preview.due.items()
                ),
                key=lambda item: item["therapist_name"],
            )
            data["without_rule"] = preview.without_rule
            data["without_value"] = preview.without_value
            data["has_rules"] = selectors.rules_for(organization).exists()
        return Response(data)


@extend_schema(tags=["finances"], request=PayoutGenerateSerializer, responses=PayoutClosingSerializer(many=True))
class PayoutGenerateView(PayoutView):
    def post(self, request):
        serializer = PayoutGenerateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        organization, membership = self.tenant
        closings = service.generate_drafts(
            organization=organization,
            month=data["month"],
            actor=request.user,
            therapist_ids={data["therapist"]} if "therapist" in data else None,
            request=request,
        )
        rows = selectors.closings_for(organization=organization, membership=membership).filter(
            pk__in=[closing.pk for closing in closings]
        )
        return Response(PayoutClosingSerializer(rows, many=True).data, status=status.HTTP_201_CREATED)


@extend_schema(tags=["finances"], responses=PayoutClosingSerializer)
class PayoutClosingView(PayoutView):
    def get(self, request, pk: int):
        return self.detail_response(pk)

    def delete(self, request, pk: int):
        try:
            service.discard_draft(actor=request.user, closing=self.closing(pk), request=request)
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["finances"], request=PayoutConfirmSerializer, responses=PayoutClosingSerializer)
class PayoutConfirmView(PayoutView):
    def post(self, request, pk: int):
        serializer = PayoutConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            service.confirm_closing(
                actor=request.user,
                closing=self.closing(pk),
                due_date=serializer.validated_data["due_date"],
                request=request,
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return self.detail_response(pk)


@extend_schema(tags=["finances"], request=None, responses=PayoutClosingSerializer)
class PayoutReopenView(PayoutView):
    def post(self, request, pk: int):
        try:
            service.reopen_closing(actor=request.user, closing=self.closing(pk), request=request)
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return self.detail_response(pk)


class PayoutRulesPermission(BasePermission):
    message = "Seu papel não permite acessar as regras de repasse."

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        _, membership = ensure_request_organization(request=request, required=True)
        action = "view" if request.method in {"GET", "HEAD", "OPTIONS"} else "manage"
        return has_capability(membership, f"settings.payout_{action}")


class PayoutRulesBase(PayoutView):
    """Regras revelam quanto cada colega recebe: o terapeuta da equipe não lê."""

    permission_classes = [PayoutRulesPermission]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if selectors.is_own_only(request.organization_membership):
            raise PermissionDenied("Seu papel não permite ver as regras de repasse.")

    def apply(self, request, rule=None) -> Any:
        organization, _ = self.tenant
        serializer = PayoutRuleSerializer(rule, data=request.data, partial=rule is not None, context={"request": request})
        serializer.is_valid(raise_exception=True)
        try:
            saved = service.save_rule(
                actor=request.user,
                organization=organization,
                data=dict(serializer.validated_data),
                rule=rule,
                request=request,
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return PayoutRuleSerializer(saved, context={"request": request}).data

    def rule(self, pk: int):
        organization, _ = self.tenant
        return get_object_or_404(selectors.rules_for(organization), pk=pk)


@extend_schema(tags=["finances"], request=PayoutRuleSerializer, responses=PayoutRuleSerializer(many=True))
class PayoutRulesView(PayoutRulesBase):
    def get(self, request):
        organization, membership = self.tenant
        rules = selectors.rules_for(organization)
        return Response(
            {
                "can_manage": has_capability(membership, "settings.payout_manage"),
                "rules": PayoutRuleSerializer(rules, many=True, context={"request": request}).data,
                "professionals": [
                    {"id": user.pk, "name": user.full_name} for user in selectors.professionals(organization)
                ],
                "settings": PayoutSettingsSerializer(selectors.payout_settings(organization)).data,
            }
        )

    def post(self, request):
        return Response(self.apply(request), status=status.HTTP_201_CREATED)


@extend_schema(tags=["finances"], request=PayoutRuleSerializer, responses=PayoutRuleSerializer)
class PayoutRuleDetailView(PayoutRulesBase):
    def patch(self, request, pk: int):
        return Response(self.apply(request, self.rule(pk)))

    def delete(self, request, pk: int):
        service.delete_rule(actor=request.user, rule=self.rule(pk), request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["finances"], request=PayoutSettingsSerializer, responses=PayoutSettingsSerializer)
class PayoutSettingsView(PayoutRulesBase):
    def patch(self, request):
        organization, _ = self.tenant
        serializer = PayoutSettingsSerializer(
            selectors.payout_settings(organization), data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        saved = service.update_settings(
            actor=request.user, organization=organization, data=dict(serializer.validated_data), request=request
        )
        return Response(PayoutSettingsSerializer(saved).data)
