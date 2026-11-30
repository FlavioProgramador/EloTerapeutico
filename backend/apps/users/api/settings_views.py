"""Views das Configurações da conta: perfil, foto, consultório, logo e recebimentos."""

from __future__ import annotations

import logging
import uuid

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import FileResponse, Http404
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.organizations.models import ClinicProfile

from ..models import PracticeSettings
from ..services.sessions import SESSION_CLAIM, revoke_other_user_sessions
from ..services.settings import (
    MAX_AVATAR_BYTES,
    MAX_LOGO_BYTES,
    can_manage_finances,
    can_manage_organization,
    can_manage_organization_settings,
    ensure_practice_settings,
    image_content_type,
    require_finance_permission,
    update_payment_details,
    update_practice_settings,
    update_profile,
    validate_image_upload,
)
from .serializers import (
    PaymentDetailsSerializer,
    PracticeSettingsSerializer,
    UserProfileSerializer,
    UserProfileUpdateSerializer,
)

logger = logging.getLogger(__name__)


def _delete_stored_file(storage, name: str) -> None:
    """Remove o arquivo antigo; uma falha aqui não desfaz a troca já salva.

    A logo da clínica nasceu como cópia da logo do consultório e pode apontar para
    o mesmo arquivo: só apaga quando ninguém mais o usa.
    """

    if PracticeSettings.objects.filter(logo=name).exists() or ClinicProfile.objects.filter(logo=name).exists():
        return

    try:
        storage.delete(name)
    except OSError:
        logger.warning("settings_image_cleanup_failed")


def _capabilities(request) -> dict[str, bool]:
    return {
        "manage_finances": can_manage_finances(request),
        "manage_organization": can_manage_organization(request),
        "manage_organization_settings": can_manage_organization_settings(request),
    }


def _audit_fields(request, obj, action: str, fields) -> None:
    """Registra só os nomes dos campos alterados, nunca os valores."""

    names = ",".join(sorted(fields))[:400]
    log_access(
        request,
        AuditLog.Action.UPDATE,
        obj=obj,
        obj_repr=f"{obj._meta.label}#{obj.pk} action={action} fields={names}",
    )


@extend_schema(tags=["users"])
class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        data = UserProfileSerializer(request.user).data
        return Response({**data, "capabilities": _capabilities(request)})

    def patch(self, request):
        serializer = UserProfileUpdateSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        user = update_profile(request=request, user=request.user, data=dict(serializer.validated_data))
        _audit_fields(request, user, "profile_updated", serializer.validated_data.keys())
        data = UserProfileSerializer(user).data
        return Response({**data, "capabilities": _capabilities(request)})

    put = patch


def _store_image(field_file, upload, *, prefix: str) -> None:
    extension = validate_image_upload(upload, max_bytes=MAX_LOGO_BYTES)
    old_name = field_file.name if field_file else ""
    field_file.save(f"{prefix}-{uuid.uuid4().hex}.{extension}", upload, save=True)
    if old_name:
        _delete_stored_file(field_file.storage, old_name)


def _image_response(field_file):
    if not field_file:
        raise Http404
    try:
        handle = field_file.open("rb")
    except (FileNotFoundError, OSError) as exc:
        raise Http404 from exc
    response = FileResponse(handle, content_type=image_content_type(field_file))
    response["Cache-Control"] = "private, max-age=300"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _upload_from(request):
    upload = request.FILES.get("file")
    if upload is None:
        raise ValidationError({"file": "Envie um arquivo de imagem."})
    return upload


@extend_schema(tags=["users"])
class AvatarView(APIView):
    """Foto do perfil: servida só para o próprio usuário autenticado."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser]

    def get(self, request):
        return _image_response(request.user.avatar)

    def post(self, request):
        upload = _upload_from(request)
        if upload.size > MAX_AVATAR_BYTES:
            raise ValidationError({"file": "A foto deve ter até 2 MB."})
        try:
            _store_image(request.user.avatar, upload, prefix=f"user-{request.user.pk}")
        except DjangoValidationError as exc:
            raise ValidationError({"file": exc.messages}) from exc
        _audit_fields(request, request.user, "avatar_updated", ["avatar"])
        return Response(UserProfileSerializer(request.user).data, status=status.HTTP_200_OK)

    def delete(self, request):
        user = request.user
        if user.avatar:
            name = user.avatar.name
            user.avatar = None
            user.save(update_fields=["avatar"])
            _delete_stored_file(user._meta.get_field("avatar").storage, name)
            _audit_fields(request, user, "avatar_removed", ["avatar"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["users"], responses=PracticeSettingsSerializer)
class PracticeSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        settings_obj = ensure_practice_settings(request.user)
        return Response(PracticeSettingsSerializer(settings_obj).data)

    def patch(self, request):
        settings_obj = ensure_practice_settings(request.user)
        serializer = PracticeSettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        clinic_name = data.pop("user", {}).get("clinic_name")
        settings_obj = update_practice_settings(
            request=request,
            settings_obj=settings_obj,
            data=data,
            clinic_name=clinic_name,
        )
        changed = [*data.keys(), *(["clinic_name"] if clinic_name is not None else [])]
        _audit_fields(request, settings_obj, "settings_updated", changed)
        return Response(PracticeSettingsSerializer(settings_obj).data)

    put = patch


@extend_schema(tags=["users"])
class PracticeLogoView(APIView):
    """Logo do consultório, usada no cabeçalho de documentos e PDFs."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser]

    def get(self, request):
        return _image_response(ensure_practice_settings(request.user).logo)

    def post(self, request):
        settings_obj = ensure_practice_settings(request.user)
        upload = _upload_from(request)
        try:
            _store_image(settings_obj.logo, upload, prefix=f"practice-{settings_obj.pk}")
        except DjangoValidationError as exc:
            raise ValidationError({"file": exc.messages}) from exc
        _audit_fields(request, settings_obj, "logo_updated", ["logo"])
        return Response(PracticeSettingsSerializer(settings_obj).data)

    def delete(self, request):
        settings_obj = ensure_practice_settings(request.user)
        if settings_obj.logo:
            name = settings_obj.logo.name
            settings_obj.logo = None
            settings_obj.save(update_fields=["logo", "updated_at"])
            _delete_stored_file(settings_obj._meta.get_field("logo").storage, name)
            _audit_fields(request, settings_obj, "logo_removed", ["logo"])
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["users"], responses=PaymentDetailsSerializer)
class PaymentDetailsView(APIView):
    """Chave PIX e dados bancários: leitura e escrita só para quem gere finanças."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        require_finance_permission(request)
        settings_obj = ensure_practice_settings(request.user)
        response = Response(PaymentDetailsSerializer(settings_obj).data)
        response["Cache-Control"] = "no-store"
        return response

    def patch(self, request):
        require_finance_permission(request)
        settings_obj = ensure_practice_settings(request.user)
        serializer = PaymentDetailsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        settings_obj = update_payment_details(
            request=request,
            settings_obj=settings_obj,
            data=dict(serializer.validated_data),
        )
        _audit_fields(request, settings_obj, "payment_details_updated", serializer.validated_data.keys())
        response = Response(PaymentDetailsSerializer(settings_obj).data)
        response["Cache-Control"] = "no-store"
        return response


@extend_schema(tags=["auth"])
class RevokeOtherSessionsView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        token = getattr(request, "auth", None)
        current = token.get(SESSION_CLAIM) if token is not None and hasattr(token, "get") else None
        if not current:
            raise ValidationError({"detail": "Não foi possível identificar a sessão atual."})
        revoked = revoke_other_user_sessions(user=request.user, current_public_id=current)
        return Response({"message": "Outras sessões encerradas.", "revoked_sessions": revoked})
