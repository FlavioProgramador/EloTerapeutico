"""API da tela WhatsApp, em Configurações."""

from __future__ import annotations

from typing import Any, cast

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.communications.api.v1.permissions import CanAccessCommunications
from apps.communications.models import WhatsAppSettings
from apps.communications.services import whatsapp as service
from apps.core.public_errors import public_message
from apps.organizations.permissions import has_capability, require_capability


class WhatsAppMessageSerializer(serializers.Serializer):
    key = serializers.ChoiceField(choices=sorted(service.MESSAGES))
    enabled = serializers.BooleanField(required=False)
    lead = serializers.IntegerField(required=False)
    body = serializers.CharField(required=False, allow_blank=True, max_length=4000)
    meta_name = serializers.CharField(required=False, allow_blank=True, max_length=512)


class WhatsAppUpdateSerializer(serializers.Serializer):
    mode = serializers.ChoiceField(choices=WhatsAppSettings.Mode.choices, required=False)
    clinic_phone = serializers.CharField(required=False, allow_blank=True, max_length=24)
    otp_meta_name = serializers.CharField(required=False, allow_blank=True, max_length=512)
    message = WhatsAppMessageSerializer(required=False)


@extend_schema(tags=["communications"], request=WhatsAppUpdateSerializer, responses=WhatsAppUpdateSerializer)
class WhatsAppSettingsView(APIView):
    permission_classes = [CanAccessCommunications]

    def respond(self, request) -> Response:
        data = service.overview(organization=request.organization, user=request.user)
        for item in data["messages"]:
            item["variables"] = service.allowed_variables(service.MESSAGES[item["key"]])
        data["can_manage"] = has_capability(request.organization_membership, "organization.manage_settings")
        return Response(data)

    def get(self, request):
        return self.respond(request)

    def patch(self, request):
        require_capability(request.organization_membership, "organization.manage_settings")
        # ``partial``: um booleano ausente não pode virar False.
        serializer = WhatsAppUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data: dict[str, Any] = dict(serializer.validated_data)
        if "message" in data:
            data["message"] = dict(cast(dict, data["message"]))
            if "key" not in data["message"]:
                raise ValidationError({"message": "Informe qual mensagem mudar."})
        try:
            service.update_whatsapp(organization=request.organization, actor=request.user, data=data, request=request)
        except DjangoPermissionDenied as exc:
            raise PermissionDenied(public_message(exc)) from exc
        except DjangoValidationError as exc:
            detail = exc.message_dict if hasattr(exc, "error_dict") else {"detail": exc.messages[0]}
            raise ValidationError(detail) from exc
        return self.respond(request)
