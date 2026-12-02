"""Configuração da página pública de agendamento (gestão) e suas imagens."""

from __future__ import annotations

import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import AllowAny, BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.communications.services.whatsapp import otp_ready
from apps.core.ratelimit import client_ip_key
from apps.organizations.permissions import has_capability
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.organizations.services.tenant_context import ensure_request_organization
from apps.scheduling.models import ClinicBookingPage
from apps.scheduling.services import booking_page as service
from apps.scheduling.services.booking_public import clean_faq
from apps.users.api.settings_views import _image_response, _upload_from


class BookingPagePermission(BasePermission):
    """Seção Agendamento online das Configurações."""

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        _, membership = ensure_request_organization(request=request, required=True)
        read_only = request.method in {"GET", "HEAD", "OPTIONS"}
        return has_capability(membership, "settings.online_booking_view" if read_only else "settings.online_booking_manage")


class BookingPageSerializer(serializers.ModelSerializer):
    slug = serializers.CharField(max_length=60, allow_blank=True, allow_null=True, required=False)

    class Meta:
        model = ClinicBookingPage
        fields = [
            "is_enabled",
            "slug",
            "confirmation",
            "require_verification",
            "require_cpf",
            "min_notice_hours",
            "max_days_ahead",
            "primary_color",
            "secondary_color",
            "welcome",
            "description",
            "policy",
            "show_contact",
            "show_price",
            "faq",
        ]

    def validate_slug(self, value):
        value = (value or "").strip().lower()
        if value and not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value):
            raise ValidationError("Use só letras minúsculas, números e hífen, por exemplo minha-clinica.")
        return value

    def validate_faq(self, value):
        try:
            return clean_faq(value)
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict.get("faq", exc.messages)) from exc

    def validate_primary_color(self, value):
        return value.upper()

    def validate_secondary_color(self, value):
        return value.upper()


class ListedSerializer(serializers.Serializer):
    therapist = serializers.IntegerField(min_value=1)
    listed = serializers.BooleanField()


def errors(exc: DjangoValidationError) -> ValidationError:
    return ValidationError(exc.message_dict if hasattr(exc, "error_dict") else {"detail": " ".join(exc.messages)})


class BookingPageBase(APIView):
    permission_classes = [BookingPagePermission]

    def respond(self, request) -> Response:
        organization = request.organization
        page = service.page_for(organization)
        version = page.updated_at.isoformat() if page.updated_at else ""
        return Response(
            {
                **BookingPageSerializer(page).data,
                "slug": page.slug or "",
                "default_slug": organization.slug,
                "public_path": service.public_path(organization, page),
                "has_logo": bool(page.logo),
                "has_clinic_logo": bool(get_clinic_profile(organization).logo),
                "has_banner": bool(page.banner),
                "image_version": version,
                "otp_ready": otp_ready(organization),
                "professionals": service.professionals(organization),
                "can_manage": has_capability(request.organization_membership, "settings.online_booking_manage"),
            }
        )


@extend_schema(tags=["scheduling"], request=BookingPageSerializer, responses=BookingPageSerializer)
class BookingPageView(BookingPageBase):
    def get(self, request):
        return self.respond(request)

    def patch(self, request):
        serializer = BookingPageSerializer(service.page_for(request.organization), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            service.save_page(
                organization=request.organization,
                actor=request.user,
                data=dict(serializer.validated_data),
                request=request,
            )
        except DjangoValidationError as exc:
            raise errors(exc) from exc
        return self.respond(request)


@extend_schema(tags=["scheduling"], request=ListedSerializer, responses=BookingPageSerializer)
class BookingPageProfessionalView(BookingPageBase):
    def post(self, request):
        serializer = ListedSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            service.set_listed(
                organization=request.organization,
                actor=request.user,
                therapist_id=serializer.validated_data["therapist"],
                listed=serializer.validated_data["listed"],
                request=request,
            )
        except DjangoValidationError as exc:
            raise errors(exc) from exc
        return self.respond(request)


def _kind(kind: str) -> str:
    if kind not in service.IMAGE_LIMITS:
        raise NotFound()
    return kind


@extend_schema(tags=["scheduling"], responses=BookingPageSerializer)
class BookingPageImageView(BookingPageBase):
    parser_classes = [MultiPartParser]

    def get(self, request, kind: str):
        return _image_response(getattr(service.page_for(request.organization), _kind(kind)))

    def post(self, request, kind: str):
        try:
            service.save_image(
                organization=request.organization,
                actor=request.user,
                kind=_kind(kind),
                upload=_upload_from(request),
                request=request,
            )
        except DjangoValidationError as exc:
            raise ValidationError({"file": exc.messages}) from exc
        return self.respond(request)

    def delete(self, request, kind: str):
        service.remove_image(organization=request.organization, actor=request.user, kind=_kind(kind), request=request)
        return self.respond(request)


@extend_schema(tags=["scheduling"], responses={(200, "image/*"): bytes})
@method_decorator(ratelimit(key=client_ip_key, rate="120/m", block=True, method="GET"), name="get")
class PublicBookingImageView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, slug: str, kind: str):
        organization = service.organization_by_slug(slug)
        if organization is None or not service.page_for(organization).is_enabled:
            raise NotFound()
        return _image_response(service.public_image(organization, _kind(kind)))


@extend_schema(tags=["scheduling"], request=None, responses=None)
@method_decorator(ratelimit(key=client_ip_key, rate="3/m", block=True, method="POST"), name="post")
@method_decorator(ratelimit(key=client_ip_key, rate="12/h", block=True, method="POST"), name="post")
class PublicBookingCodeView(APIView):
    """Envia o código ao WhatsApp. A resposta é a mesma exista ou não cadastro com o número."""

    permission_classes = [AllowAny]
    authentication_classes: list = []

    def post(self, request, slug: str):
        organization = service.organization_by_slug(slug)
        if organization is None:
            raise NotFound()
        try:
            service.request_code(organization, str(request.data.get("phone") or "")[:24])
        except DjangoValidationError as exc:
            raise ValidationError({"phone": exc.messages[0]}) from exc
        return Response({"sent": True}, headers={"Cache-Control": "no-store"})
