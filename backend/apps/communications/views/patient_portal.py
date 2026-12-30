"""Rotas públicas do portal do paciente.

A sessão chega no cabeçalho ``X-Portal-Session``: quem o preenche é o servidor
Next.js, a partir de um cookie httpOnly que o JavaScript da página não lê.
"""

from __future__ import annotations

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.public_errors import public_message
from apps.core.ratelimit import client_ip_key

from ..services.patient_portal import (
    action_link,
    answer_task,
    end_session,
    exchange_link,
    overview,
    request_access,
    session_for,
)

SESSION_HEADER = "X-Portal-Session"


def _no_store(response: Response) -> Response:
    response["Cache-Control"] = "no-store, private, max-age=0"
    response["Referrer-Policy"] = "no-referrer"
    return response


def _denied(message: str) -> Response:
    return _no_store(Response({"code": "portal_session_invalid", "detail": message}, status=status.HTTP_401_UNAUTHORIZED))


class _EmailSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class _TokenSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=128)


class _ActionSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=["appointment", "charge", "document", "signature", "form"])
    id = serializers.IntegerField(min_value=1)


class _TaskSerializer(serializers.Serializer):
    id = serializers.IntegerField(min_value=1)
    done = serializers.BooleanField()
    comment = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")


class _SlotsSerializer(serializers.Serializer):
    start = serializers.DateField()


class _BookingSerializer(serializers.Serializer):
    start = serializers.DateTimeField()
    modality = serializers.CharField(max_length=20)
    message = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class _PortalView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []


@method_decorator(ratelimit(key=client_ip_key, rate="5/m", block=True, method="POST"), name="post")
@method_decorator(ratelimit(key=client_ip_key, rate="30/h", block=True, method="POST"), name="post")
class PatientPortalRequestLinkView(_PortalView):
    def post(self, request):
        serializer = _EmailSerializer(data=request.data)
        if serializer.is_valid():
            request_access(serializer.validated_data["email"])
        # Mesma resposta para qualquer e-mail: não revela quem é paciente.
        return _no_store(Response({"sent": True}))


@method_decorator(ratelimit(key=client_ip_key, rate="10/m", block=True, method="POST"), name="post")
class PatientPortalExchangeView(_PortalView):
    def post(self, request):
        serializer = _TokenSerializer(data=request.data)
        if not serializer.is_valid():
            return _denied("Link de acesso inválido.")
        try:
            session, raw = exchange_link(serializer.validated_data["token"])
        except DjangoPermissionDenied as exc:
            return _denied(public_message(exc, "Seu acesso expirou. Peça um novo link."))
        return _no_store(Response({"session": raw, "expires_at": session.expires_at}))


@method_decorator(ratelimit(key=client_ip_key, rate="60/m", block=True, method="GET"), name="get")
class PatientPortalOverviewView(_PortalView):
    def get(self, request):
        try:
            session = session_for(request.headers.get(SESSION_HEADER, ""))
        except DjangoPermissionDenied as exc:
            return _denied(public_message(exc, "Seu acesso expirou. Peça um novo link."))
        return _no_store(Response(overview(session)))


@method_decorator(ratelimit(key=client_ip_key, rate="30/m", block=True, method="POST"), name="post")
class PatientPortalActionView(_PortalView):
    def post(self, request):
        try:
            session = session_for(request.headers.get(SESSION_HEADER, ""))
        except DjangoPermissionDenied as exc:
            return _denied(public_message(exc, "Seu acesso expirou. Peça um novo link."))
        serializer = _ActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            path = action_link(session, kind=serializer.validated_data["kind"], item_id=serializer.validated_data["id"])
        except DjangoValidationError as exc:
            return _no_store(Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST))
        return _no_store(Response({"path": path}))


@method_decorator(ratelimit(key=client_ip_key, rate="30/m", block=True, method="POST"), name="post")
class PatientPortalTaskView(_PortalView):
    """O paciente marca a tarefa como feita (ou desfaz) e deixa um comentário."""

    def post(self, request):
        try:
            session = session_for(request.headers.get(SESSION_HEADER, ""))
        except DjangoPermissionDenied as exc:
            return _denied(public_message(exc, "Seu acesso expirou. Peça um novo link."))
        serializer = _TaskSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            answer_task(session, task_id=data["id"], done=data["done"], comment=data["comment"])
        except DjangoValidationError as exc:
            return _no_store(Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST))
        return _no_store(Response({"status": "success"}))


@method_decorator(ratelimit(key=client_ip_key, rate="60/m", block=True, method="POST"), name="post")
class PatientPortalSlotsView(_PortalView):
    """Horários livres de quem atende o paciente, sete dias por vez. POST para passar pelo BFF como as demais."""

    def post(self, request):
        from apps.scheduling.services.portal_booking import portal_slots

        try:
            session = session_for(request.headers.get(SESSION_HEADER, ""))
        except DjangoPermissionDenied as exc:
            return _denied(public_message(exc, "Seu acesso expirou. Peça um novo link."))
        serializer = _SlotsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            return _no_store(Response(portal_slots(session.patient, start=serializer.validated_data["start"])))
        except DjangoValidationError as exc:
            return _no_store(Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST))


@method_decorator(ratelimit(key=client_ip_key, rate="10/m", block=True, method="POST"), name="post")
class PatientPortalBookView(_PortalView):
    def post(self, request):
        from apps.scheduling.services.portal_booking import book_from_portal

        try:
            session = session_for(request.headers.get(SESSION_HEADER, ""))
        except DjangoPermissionDenied as exc:
            return _denied(public_message(exc, "Seu acesso expirou. Peça um novo link."))
        serializer = _BookingSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            booking = book_from_portal(session.patient, **serializer.validated_data)
        except DjangoValidationError as exc:
            return _no_store(Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST))
        return _no_store(Response({"status": booking.status}, status=status.HTTP_201_CREATED))


class PatientPortalLogoutView(_PortalView):
    def post(self, request):
        end_session(request.headers.get(SESSION_HEADER, ""))
        return _no_store(Response(status=status.HTTP_204_NO_CONTENT))
