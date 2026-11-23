"""Confirmação de e-mail: abrir o link e pedir um novo envio."""

from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.ratelimit import client_ip_key

from ..services.email_verification import EmailConfirmationError, confirm


class _TokenSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=512)


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key=client_ip_key, rate="20/m", block=True, method="POST"), name="post")
class EmailConfirmView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list[type] = []

    def post(self, request):
        serializer = _TokenSerializer(data=request.data)
        if not serializer.is_valid():
            return Response({"detail": EmailConfirmationError.message}, status=status.HTTP_400_BAD_REQUEST)
        try:
            confirm(serializer.validated_data["token"])
        except EmailConfirmationError:
            return Response({"detail": EmailConfirmationError.message}, status=status.HTTP_400_BAD_REQUEST)
        return Response({"confirmed": True})


@extend_schema(tags=["auth"])
@method_decorator(ratelimit(key="user", rate="3/h", block=True, method="POST"), name="post")
class EmailResendView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        from apps.billing.api.public.views.registration import _enqueue_email_confirmation

        if request.user.email_verified_at is not None:
            return Response({"confirmed": True})
        _enqueue_email_confirmation(request.user.pk)
        return Response({"sent": True})
