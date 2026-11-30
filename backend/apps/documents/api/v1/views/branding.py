"""API da identidade visual dos documentos."""

from __future__ import annotations

from typing import Any, cast

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import HttpResponse
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.documents.selectors.branding import branding_for
from apps.documents.services import branding as service
from apps.documents.services.branding_preview import preview_pdf
from apps.organizations.permissions import has_capability
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.organizations.services.tenant_context import ensure_request_organization
from apps.users.api.settings_views import _image_response, _upload_from


class BrandingPermission(BasePermission):
    """Ver exige ``documents.view``; alterar, a gestão da organização."""

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        _, membership = ensure_request_organization(request=request, required=True)
        read_only = request.method in {"GET", "HEAD", "OPTIONS"}
        return has_capability(membership, "documents.view" if read_only else "organization.manage_settings")


class BrandingConfigSerializer(serializers.Serializer):
    """Só para o contrato: a validação completa fica em ``clean_config``."""

    config = serializers.DictField()


class BrandingBase(APIView):
    permission_classes = [BrandingPermission]

    @property
    def organization(self) -> Any:
        return cast(Any, self.request).organization

    def config(self, request) -> dict[str, Any]:
        serializer = BrandingConfigSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data["config"]

    def respond(self) -> Response:
        branding = branding_for(self.organization)
        membership = cast(Any, self.request).organization_membership
        return Response(
            {
                "config": service.config_of(branding),
                "defaults": service.DEFAULT_CONFIG,
                "is_active": branding.is_active,
                "has_own_logo": bool(branding.logo),
                "own_logo_version": branding.updated_at.isoformat() if branding.logo else "",
                "has_clinic_logo": bool(get_clinic_profile(self.organization).logo),
                "variables": service.branding_variables(self.organization),
                "header_variables": service.HEADER_VARIABLES,
                "footer_variables": service.FOOTER_VARIABLES,
                "can_manage": has_capability(membership, "organization.manage_settings"),
            }
        )


def _raise(exc: DjangoValidationError) -> ValidationError:
    return ValidationError(exc.message_dict if hasattr(exc, "error_dict") else {"file": exc.messages})


@extend_schema(tags=["documents"], request=BrandingConfigSerializer, responses=BrandingConfigSerializer)
class DocumentBrandingView(BrandingBase):
    def get(self, request):
        return self.respond()

    def put(self, request):
        try:
            service.save_branding(
                actor=request.user, organization=self.organization, data=self.config(request), request=request
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return self.respond()

    def delete(self, request):
        service.reset_branding(actor=request.user, organization=self.organization, request=request)
        return self.respond()


@extend_schema(tags=["documents"], responses=BrandingConfigSerializer)
class DocumentBrandingLogoView(BrandingBase):
    parser_classes = [MultiPartParser]

    def get(self, request):
        return _image_response(branding_for(self.organization).logo)

    def post(self, request):
        try:
            service.save_logo(
                actor=request.user, organization=self.organization, upload=_upload_from(request), request=request
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return self.respond()

    def delete(self, request):
        service.remove_logo(actor=request.user, organization=self.organization, request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["documents"], request=BrandingConfigSerializer, responses={(200, "application/pdf"): bytes})
@method_decorator(ratelimit(key="user", rate="30/m", block=True, method="POST"), name="post")
class DocumentBrandingPreviewView(BrandingBase):
    """PDF de exemplo com o que está na tela, sem salvar nada."""

    def post(self, request):
        branding = branding_for(self.organization)
        try:
            config = service.clean_config(self.config(request), base=service.config_of(branding))
            content = preview_pdf(branding, config)
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        response = HttpResponse(content, content_type="application/pdf")
        response["Content-Disposition"] = 'inline; filename="exemplo.pdf"'
        response["Cache-Control"] = "no-store"
        return response
