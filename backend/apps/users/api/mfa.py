"""Endpoints da verificação em duas etapas (app autenticador)."""

from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.ratelimit import client_ip_key

from ..services import mfa


def _error(exc: mfa.MFAError) -> Response:
    return Response(
        {"error": {"code": exc.code.upper(), "message": exc.message}, "detail": exc.message},
        status=status.HTTP_400_BAD_REQUEST,
    )


class _PasswordSerializer(serializers.Serializer):
    password = serializers.CharField(required=False, allow_blank=True, trim_whitespace=False, max_length=512)


class _CodeSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=32)


class _DisableSerializer(_PasswordSerializer, _CodeSerializer):
    pass


class _LoginSerializer(_CodeSerializer):
    mfa_token = serializers.CharField(max_length=2048)


@extend_schema(tags=["auth"])
class MFAStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(mfa.status_for(request.user))


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key="user", rate="10/m", block=True, method="POST"), name="post")
class MFASetupView(APIView):
    """Gera o segredo e o QR code. A verificação só liga depois do primeiro código."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = _PasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            data = mfa.start_setup(request.user, password=serializer.validated_data.get("password"))
        except mfa.MFAError as exc:
            return _error(exc)
        response = Response(data)
        response["Cache-Control"] = "no-store"
        return response


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key="user", rate="10/m", block=True, method="POST"), name="post")
class MFAConfirmView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = _CodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            codes = mfa.confirm_setup(request.user, code=serializer.validated_data["code"], request=request)
        except mfa.MFAError as exc:
            return _error(exc)
        response = Response({"enabled": True, "recovery_codes": codes})
        response["Cache-Control"] = "no-store"
        return response


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key="user", rate="10/m", block=True, method="POST"), name="post")
class MFADisableView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = _DisableSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            mfa.disable(
                request.user,
                password=serializer.validated_data.get("password"),
                code=serializer.validated_data["code"],
                request=request,
            )
        except mfa.MFAError as exc:
            return _error(exc)
        return Response({"enabled": False})


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key="user", rate="10/m", block=True, method="POST"), name="post")
class MFARecoveryCodesView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = _CodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            codes = mfa.regenerate_recovery_codes(request.user, code=serializer.validated_data["code"], request=request)
        except mfa.MFAError as exc:
            return _error(exc)
        response = Response({"recovery_codes": codes})
        response["Cache-Control"] = "no-store"
        return response


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key=client_ip_key, rate="10/m", block=True, method="POST"), name="post")
class MFALoginView(APIView):
    """Segunda etapa do login: troca o desafio + código por uma sessão."""

    permission_classes = [AllowAny]
    authentication_classes: list[type] = []

    def post(self, request):
        serializer = _LoginSerializer(data=request.data)
        if not serializer.is_valid():
            return _error(mfa.MFAError("invalid_code"))
        try:
            result = mfa.complete_login(
                serializer.validated_data["mfa_token"],
                serializer.validated_data["code"],
                request=request,
            )
        except mfa.MFAError as exc:
            return _error(exc)
        return Response(result)
