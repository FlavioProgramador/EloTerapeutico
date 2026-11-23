"""Autoatendimento de privacidade: exportar dados, pedir exclusão e logins conectados."""

import json

from django.http import HttpResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from ..services import privacy


def _error(exc: privacy.PrivacyError) -> Response:
    return Response(
        {"error": {"code": exc.code.upper(), "message": exc.message}, "detail": exc.message},
        status=status.HTTP_400_BAD_REQUEST,
    )


class _DeletionSerializer(serializers.Serializer):
    password = serializers.CharField(required=False, allow_blank=True, trim_whitespace=False, max_length=512)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=1000)


def _deletion_payload(deletion):
    if deletion is None:
        return {"pending": False, "requested_at": None}
    return {"pending": True, "requested_at": deletion.requested_at}


@extend_schema(tags=["users"])
@method_decorator(ratelimit(key="user", rate="5/h", block=True, method="GET"), name="get")
class AccountExportView(APIView):
    """Baixa um JSON com os dados da conta (não inclui prontuários)."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        data = privacy.export_account_data(request.user, request=request)
        response = HttpResponse(
            json.dumps(data, ensure_ascii=False, indent=2),
            content_type="application/json; charset=utf-8",
        )
        response["Content-Disposition"] = f'attachment; filename="elo-meus-dados-{timezone.localdate():%Y-%m-%d}.json"'
        response["Cache-Control"] = "no-store"
        return response


@extend_schema(tags=["users"])
@method_decorator(ratelimit(key="user", rate="5/h", block=True, method="POST"), name="post")
class AccountDeletionRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_deletion_payload(privacy.current_deletion_request(request.user)))

    def post(self, request):
        serializer = _DeletionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            deletion = privacy.request_account_deletion(
                request.user,
                password=serializer.validated_data.get("password"),
                reason=serializer.validated_data.get("reason", ""),
                request=request,
            )
        except privacy.PrivacyError as exc:
            return _error(exc)
        return Response(_deletion_payload(deletion), status=status.HTTP_201_CREATED)

    def delete(self, request):
        try:
            privacy.cancel_account_deletion(request.user)
        except privacy.PrivacyError as exc:
            return _error(exc)
        return Response(_deletion_payload(None))


@extend_schema(tags=["users"])
class ConnectedAccountsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(
            {
                "accounts": privacy.connected_accounts(request.user),
                "has_password": request.user.has_usable_password(),
            }
        )


@extend_schema(tags=["users"])
class ConnectedAccountDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, provider: str):
        try:
            privacy.unlink_account(request.user, provider, request=request)
        except privacy.PrivacyError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)
