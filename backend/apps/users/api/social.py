"""Endpoints do login com Google e Microsoft.

São chamados só pelo BFF do Next: ele guarda ``flow`` e ``pending`` em cookies
HttpOnly e nunca entrega ao navegador tokens do provedor ou do Elo.
"""

from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.ratelimit import client_ip_key

from ..services.social_auth import (
    SocialAuthError,
    complete_flow,
    configured_providers,
    get_provider,
    link_with_password,
    read_pending,
    resolve_identity,
    start_flow,
)


def _error(exc: SocialAuthError, http_status: int = status.HTTP_400_BAD_REQUEST) -> Response:
    return Response(
        {"error": {"code": exc.code.upper(), "message": exc.message}, "detail": exc.message},
        status=http_status,
    )


class _StartSerializer(serializers.Serializer):
    next = serializers.CharField(required=False, allow_blank=True, max_length=300)


class _CallbackSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=4096)
    state = serializers.CharField(max_length=512)
    flow = serializers.CharField(max_length=4096)


class _PendingSerializer(serializers.Serializer):
    pending = serializers.CharField(max_length=4096)


class _LinkSerializer(_PendingSerializer):
    password = serializers.CharField(max_length=512, trim_whitespace=False, style={"input_type": "password"})


class _PublicView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[type] = []


@extend_schema(tags=["auth"])
class OAuthProvidersView(_PublicView):
    def get(self, request):
        return Response({"providers": [{"id": item.id, "name": item.name} for item in configured_providers()]})


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key=client_ip_key, rate="20/m", block=True, method="POST"), name="post")
class OAuthStartView(_PublicView):
    def post(self, request, provider: str):
        serializer = _StartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            return Response(start_flow(provider, next_path=serializer.validated_data.get("next", "")))
        except SocialAuthError as exc:
            return _error(exc, status.HTTP_404_NOT_FOUND)


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key=client_ip_key, rate="20/m", block=True, method="POST"), name="post")
class OAuthCallbackView(_PublicView):
    def post(self, request, provider: str):
        serializer = _CallbackSerializer(data=request.data)
        if not serializer.is_valid():
            return _error(SocialAuthError("invalid_flow"))
        try:
            identity, next_path = complete_flow(provider, **serializer.validated_data)
            result = resolve_identity(identity, request=request)
        except SocialAuthError as exc:
            return _error(exc)
        return Response({**result, "next": next_path})


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key=client_ip_key, rate="30/m", block=True, method="POST"), name="post")
class OAuthPendingView(_PublicView):
    """Mostra na tela com quem a pessoa entrou, sem expor o token assinado."""

    def post(self, request):
        serializer = _PendingSerializer(data=request.data)
        if not serializer.is_valid():
            return _error(SocialAuthError("invalid_pending"))
        try:
            data = read_pending(serializer.validated_data["pending"])
            provider = get_provider(data["p"])
        except SocialAuthError as exc:
            return _error(exc)
        return Response(
            {
                "kind": "link" if data.get("k") == "link" else "signup",
                "provider": provider.id,
                "provider_name": provider.name,
                "email": data.get("email", ""),
                "full_name": data.get("name", ""),
            }
        )


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key=client_ip_key, rate="5/m", block=True, method="POST"), name="post")
class OAuthLinkView(_PublicView):
    def post(self, request):
        serializer = _LinkSerializer(data=request.data)
        if not serializer.is_valid():
            return _error(SocialAuthError("invalid_credentials"))
        try:
            result = link_with_password(
                serializer.validated_data["pending"],
                serializer.validated_data["password"],
                request=request,
            )
        except SocialAuthError as exc:
            return _error(exc)
        return Response(result, status=status.HTTP_200_OK)
