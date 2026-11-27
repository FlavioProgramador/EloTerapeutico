from __future__ import annotations

from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.organizations.services.tenant_context import ensure_request_organization

from ..channel_serializers import CommunicationChannelConfigSerializer
from ..models import Communication, CommunicationChannelConfig
from ..permissions import CanAccessCommunications, CanManageCommunicationChannels
from ..providers import ProviderError, get_provider
from ..services import ensure_default_channels, normalize_phone
from ..services.channels import (
    get_channel_catalog,
    remove_channel_configuration,
    validate_channel_configuration,
)
from .common import _rate_limit


class CommunicationChannelViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    permission_classes = [
        IsAuthenticated,
        CanAccessCommunications,
        CanManageCommunicationChannels,
    ]
    serializer_class = CommunicationChannelConfigSerializer
    lookup_field = "channel"

    def _organization(self):
        organization, _ = ensure_request_organization(
            request=self.request,
            required=True,
        )
        return organization

    def get_queryset(self):
        organization = self._organization()
        ensure_default_channels(
            self.request.user,
            organization=organization,
        )
        return CommunicationChannelConfig.objects.filter(
            organization=organization
        ).order_by("channel")

    @action(detail=False, methods=["get"])
    def catalog(self, request):
        return Response(get_channel_catalog())

    @action(detail=True, methods=["post"], url_path="test-connection")
    def test_connection(self, request, channel=None):
        _rate_limit(
            f"channel-connection-test:{self._organization().pk}:{request.user.pk}:{channel}",
            limit=5,
            window_seconds=300,
        )
        config = validate_channel_configuration(self.get_object())
        return Response(self.get_serializer(config).data)

    @action(detail=True, methods=["post"])
    def activate(self, request, channel=None):
        config = self.get_object()
        if (
            config.connection_status
            != CommunicationChannelConfig.ConnectionStatus.CONFIGURED
        ):
            raise ValidationError(
                "Teste a configuração com sucesso antes de ativar o canal."
            )
        config.is_active = True
        config.save(update_fields=["is_active", "updated_at"])
        return Response(self.get_serializer(config).data)

    @action(detail=True, methods=["post"])
    def deactivate(self, request, channel=None):
        config = self.get_object()
        config.is_active = False
        config.save(update_fields=["is_active", "updated_at"])
        return Response(self.get_serializer(config).data)

    @action(detail=True, methods=["post"])
    def test(self, request, channel=None):
        organization = self._organization()
        _rate_limit(
            f"channel-message-test:{organization.pk}:{request.user.pk}:{channel}",
            limit=3,
            window_seconds=300,
        )
        config = validate_channel_configuration(self.get_object())
        destination = self._own_test_destination(
            config.channel,
            str(request.data.get("destination") or "").strip(),
        )

        provider = get_provider(config.channel, config=config)
        try:
            result = provider.send_test(request.user, destination or None)
        except ProviderError as exc:
            config.connection_status = CommunicationChannelConfig.ConnectionStatus.ERROR
            config.last_tested_at = timezone.now()
            config.last_error_code = exc.__class__.__name__[:80]
            config.last_error_message = (
                str(exc)[:255] or "Falha ao enviar a mensagem de teste."
            )
            config.save(
                update_fields=[
                    "connection_status",
                    "last_tested_at",
                    "last_error_code",
                    "last_error_message",
                    "updated_at",
                ]
            )
            raise ValidationError(config.last_error_message) from exc

        safe_metadata = {
            key: value
            for key, value in result.metadata.items()
            if key
            in {
                "manual_url",
                "requires_confirmation",
                "provider_status",
                "price",
                "price_unit",
                "simulated",
            }
        }
        return Response(
            {
                "channel": self.get_serializer(config).data,
                "test": {
                    "success": result.success,
                    "status": result.status,
                    "external_id": result.provider_message_id,
                    "metadata": safe_metadata,
                },
            },
            status=status.HTTP_202_ACCEPTED,
        )

    def _own_test_destination(self, channel: str, requested: str) -> str:
        """O teste só vai para o e-mail ou telefone da própria conta.

        Antes qualquer destino informado era aceito, o que permitia usar o
        envio de teste para mandar mensagens a terceiros.
        """

        user = self.request.user
        if channel == Communication.Channel.EMAIL:
            own = (user.email or "").strip()
            if requested and requested.casefold() != own.casefold():
                raise ValidationError(
                    {"destination": "O teste só pode ser enviado para o e-mail da sua conta."}
                )
            return own
        if channel in {
            Communication.Channel.WHATSAPP_MANUAL,
            Communication.Channel.WHATSAPP,
            Communication.Channel.SMS,
        }:
            own = normalize_phone(user.phone or "")
            if not own:
                raise ValidationError(
                    {"destination": "Cadastre seu telefone no perfil para receber o teste."}
                )
            if requested and normalize_phone(requested) != own:
                raise ValidationError(
                    {"destination": "O teste só pode ser enviado para o telefone da sua conta."}
                )
            return own
        return ""

    @action(detail=True, methods=["post"])
    def remove(self, request, channel=None):
        _rate_limit(
            f"channel-remove:{self._organization().pk}:{request.user.pk}:{channel}",
            limit=5,
            window_seconds=300,
        )
        if request.data.get("confirm") is not True:
            raise ValidationError(
                {"confirm": "Confirme a remoção da configuração."}
            )
        config = remove_channel_configuration(self.get_object())
        return Response(self.get_serializer(config).data)
