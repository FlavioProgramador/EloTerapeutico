"""Endpoints públicos do link de cadastro (sem sessão; token no corpo)."""

from __future__ import annotations

from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.services.request_context import client_ip
from apps.core.ratelimit import client_ip_key
from apps.patients.api.serializers.registration_serializers import (
    PublicRegistrationSerializer,
    RegistrationTokenSerializer,
)
from apps.patients.services.registration import (
    RegistrationLinkUnavailable,
    public_context,
    submit_registration,
)

UNAVAILABLE_MESSAGES = {
    "invalid": "Este link de cadastro não é válido. Peça um novo link ao consultório.",
    "expired": "Este link de cadastro expirou. Peça um novo link ao consultório.",
    "used": "Este cadastro já foi enviado. Se precisar corrigir algo, fale com o consultório.",
}


def _no_store(response: Response) -> Response:
    response["Cache-Control"] = "no-store, private, max-age=0"
    response["Pragma"] = "no-cache"
    response["Referrer-Policy"] = "no-referrer"
    return response


def _unavailable(exc: RegistrationLinkUnavailable) -> Response:
    reason = exc.reason if exc.reason in UNAVAILABLE_MESSAGES else "invalid"
    return _no_store(
        Response(
            {"code": f"link_{reason}", "detail": UNAVAILABLE_MESSAGES[reason]},
            status=status.HTTP_410_GONE,
        )
    )


@method_decorator(
    ratelimit(key=client_ip_key, rate="30/m", block=True, method="POST"),
    name="post",
)
class PatientRegistrationPublicContextView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = RegistrationTokenSerializer(data=request.data)
        if not serializer.is_valid():
            return _unavailable(RegistrationLinkUnavailable("invalid"))
        try:
            context = public_context(serializer.validated_data["token"])
        except RegistrationLinkUnavailable as exc:
            return _unavailable(exc)
        return _no_store(Response(context))


@method_decorator(
    ratelimit(key=client_ip_key, rate="10/m", block=True, method="POST"),
    name="post",
)
class PatientRegistrationPublicSubmitView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        serializer = PublicRegistrationSerializer(data=request.data)
        if not serializer.is_valid():
            errors = dict(serializer.errors)
            if "token" in errors:
                return _unavailable(RegistrationLinkUnavailable("invalid"))
            return _no_store(Response(errors, status=status.HTTP_400_BAD_REQUEST))
        try:
            submit_registration(
                raw_token=serializer.validated_data["token"],
                data=serializer.patient_data(),
                client_ip=client_ip(request),
            )
        except RegistrationLinkUnavailable as exc:
            return _unavailable(exc)
        return _no_store(Response({"submitted": True}, status=status.HTTP_201_CREATED))
