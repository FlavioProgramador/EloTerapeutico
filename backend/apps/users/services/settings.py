"""Casos de uso das Configurações da conta: perfil, consultório e recebimentos.

Regras centrais:
- tudo é isolado pelo usuário autenticado (cada conta edita só os próprios dados);
- dados financeiros (valor padrão da sessão, multas, PIX e banco) exigem o papel
  com ``finances.manage`` na organização ativa; recepção e leitura não editam;
- dados de pagamento nunca vão para logs nem para a auditoria (só os nomes dos
  campos alterados).
"""

from __future__ import annotations

import base64
from typing import Any

from django.core.exceptions import ValidationError
from django.db import transaction
from rest_framework.exceptions import APIException, PermissionDenied

from apps.organizations.models import OrganizationMembership, ProfessionalProfile
from apps.organizations.permissions import has_capability
from apps.organizations.services.tenant_context import ensure_request_organization
from apps.users.models import PracticeSettings, User

FINANCIAL_PROFILE_FIELDS = frozenset({"default_session_value"})
FINANCIAL_PRACTICE_FIELDS = frozenset(
    {
        "charge_late_cancellation",
        "late_cancellation_fee_percent",
        "charge_no_show",
        "no_show_fee_percent",
    }
)
PAYMENT_FIELDS = (
    "pix_key_type",
    "pix_key",
    "bank_code",
    "bank_name",
    "bank_agency",
    "bank_account",
    "bank_account_type",
    "account_holder_name",
    "account_holder_document",
    "payment_instructions",
)

MAX_AVATAR_BYTES = 2 * 1024 * 1024
MAX_LOGO_BYTES = 2 * 1024 * 1024
ALLOWED_IMAGE_FORMATS = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp"}


def _active_membership(request) -> OrganizationMembership | None:
    membership = getattr(request, "organization_membership", None)
    if membership is not None:
        return membership
    try:
        _, membership = ensure_request_organization(request=request, required=False)
    except APIException:
        return None
    return membership


def can_manage_finances(request) -> bool:
    """Quem pode ver e alterar valores, multas e dados de recebimento."""

    user: User = request.user
    if user.role == User.Role.SECRETARY:
        return False
    membership = _active_membership(request)
    if membership is None:
        return True
    return has_capability(membership, "finances.manage")


def can_manage_organization(request) -> bool:
    membership = _active_membership(request)
    return membership is not None and has_capability(membership, "organization.update")


def can_manage_organization_settings(request) -> bool:
    membership = _active_membership(request)
    return membership is not None and has_capability(membership, "settings.attendance_manage")


def require_finance_permission(request) -> None:
    if not can_manage_finances(request):
        raise PermissionDenied("Seu papel não permite alterar dados financeiros.")


def ensure_practice_settings(user: User) -> PracticeSettings:
    settings_obj, _ = PracticeSettings.objects.get_or_create(
        user=user,
        defaults={
            "trade_name": "",
            "phone": user.phone,
            "email": user.email,
            "address": user.professional_address or {},
            "timezone": user.timezone,
        },
    )
    return settings_obj


def _sync_professional_profile(request, user: User) -> None:
    """Mantém o perfil profissional da organização ativa igual ao perfil da conta."""

    membership = _active_membership(request)
    if membership is None or membership.user_id != user.pk:
        return
    profile = ProfessionalProfile.objects.filter(membership=membership).first()
    if profile is None:
        return
    profile.display_name = (user.display_name or user.full_name)[:160]
    profile.professional_title = (user.profession or "")[:120]
    profile.council_type = (user.council_type or "")[:40]
    profile.council_number = (user.crp_number or "")[:40]
    profile.bio = user.bio or ""
    profile.phone = (user.phone or "")[:24]
    profile.specialties = [user.specialty] if user.specialty else []
    profile.default_session_value = user.default_session_value
    profile.save()


@transaction.atomic
def update_profile(*, request, user: User, data: dict[str, Any]) -> User:
    if FINANCIAL_PROFILE_FIELDS & data.keys():
        require_finance_permission(request)
    for field, value in data.items():
        setattr(user, field, value)
    user.save(update_fields=[*data.keys()] if data else None)
    _sync_professional_profile(request, user)
    return user


def _sync_organization(request, user: User, settings_obj: PracticeSettings) -> None:
    """Espelha os dados do consultório na organização ativa (nome no seletor, e-mails)."""

    if not can_manage_organization(request):
        return
    membership = _active_membership(request)
    if membership is None:
        return
    organization = membership.organization
    organization.name = (user.clinic_name or organization.name)[:160]
    organization.legal_name = (settings_obj.trade_name or "")[:200]
    organization.document = (settings_obj.document or "")[:32]
    organization.email = settings_obj.email or ""
    organization.phone = (settings_obj.phone or "")[:24]
    organization.timezone = settings_obj.timezone
    organization.save(update_fields=["name", "legal_name", "document", "email", "phone", "timezone", "updated_at"])


@transaction.atomic
def update_practice_settings(
    *,
    request,
    settings_obj: PracticeSettings,
    data: dict[str, Any],
    clinic_name: str | None = None,
) -> PracticeSettings:
    if FINANCIAL_PRACTICE_FIELDS & data.keys():
        require_finance_permission(request)
    for field, value in data.items():
        setattr(settings_obj, field, value)
    settings_obj.save()
    user: User = request.user
    user_fields: list[str] = []
    if clinic_name is not None and clinic_name != user.clinic_name:
        user.clinic_name = clinic_name
        user_fields.append("clinic_name")
    # Um único fuso para a conta: o do consultório vale também para o perfil.
    if "timezone" in data and data["timezone"] != user.timezone:
        user.timezone = data["timezone"]
        user_fields.append("timezone")
    if user_fields:
        user.save(update_fields=user_fields)
    institutional = {"trade_name", "document", "email", "phone", "timezone"}
    if clinic_name is not None or institutional & data.keys():
        _sync_organization(request, user, settings_obj)
    return settings_obj


@transaction.atomic
def update_payment_details(*, request, settings_obj: PracticeSettings, data: dict[str, Any]) -> PracticeSettings:
    require_finance_permission(request)
    for field, value in data.items():
        setattr(settings_obj, field, value)
    settings_obj.save(update_fields=[*data.keys(), "updated_at"])
    return settings_obj


def validate_image_upload(file, *, max_bytes: int) -> str:
    """Confere tamanho e conteúdo real da imagem; devolve a extensão segura."""

    if file is None:
        raise ValidationError("Envie um arquivo de imagem.")
    if file.size > max_bytes:
        raise ValidationError(f"A imagem deve ter até {max_bytes // (1024 * 1024)} MB.")
    from PIL import Image, UnidentifiedImageError

    try:
        file.seek(0)
        with Image.open(file) as image:
            image_format = image.format
            image.verify()
            width, height = image.size
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise ValidationError("Arquivo de imagem inválido.") from exc
    finally:
        file.seek(0)
    if image_format not in ALLOWED_IMAGE_FORMATS:
        raise ValidationError("Use uma imagem JPG, PNG ou WebP.")
    if width < 32 or height < 32 or width > 6000 or height > 6000:
        raise ValidationError("A imagem deve ter entre 32 e 6000 pixels de lado.")
    return {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}[image_format]


def image_content_type(field_file) -> str:
    name = (field_file.name or "").lower()
    if name.endswith(".png"):
        return "image/png"
    if name.endswith(".webp"):
        return "image/webp"
    return "image/jpeg"


def format_address(address: dict[str, Any] | None) -> str:
    if not address:
        return ""
    street = ", ".join(
        part for part in (address.get("street"), address.get("number"), address.get("complement")) if part
    )
    district = address.get("district") or ""
    city = " - ".join(part for part in (address.get("city"), address.get("state")) if part)
    zip_code = address.get("zip_code") or ""
    return " · ".join(part for part in (street, district, city, f"CEP {zip_code}" if zip_code else "") if part)


def professional_registration(user: User) -> str:
    """Registro com a sigla do conselho, como "CRP 06/123456", sem repetir a sigla já digitada no número."""

    council, number = (user.council_type or "").strip(), (user.crp_number or "").strip()
    if not council or not number or number.casefold().startswith(council.casefold()):
        return number
    return f"{council} {number}"


def get_practice_branding(user: User) -> dict[str, str]:
    """Identidade do consultório para cabeçalhos de documentos e PDFs.

    A logo vem como data URI, pronta para ``<img src>`` no HTML do WeasyPrint,
    sem expor o caminho do arquivo privado.
    """

    settings_obj = PracticeSettings.objects.filter(user=user).first()
    logo_data_uri = ""
    if settings_obj is not None and settings_obj.logo:
        try:
            with settings_obj.logo.open("rb") as handle:
                encoded = base64.b64encode(handle.read()).decode("ascii")
            logo_data_uri = f"data:{image_content_type(settings_obj.logo)};base64,{encoded}"
        except (OSError, ValueError):
            logo_data_uri = ""
    return {
        "clinic_name": user.clinic_name or (settings_obj.trade_name if settings_obj else "") or "",
        "legal_name": settings_obj.trade_name if settings_obj else "",
        "document": settings_obj.document if settings_obj else "",
        "address": format_address(settings_obj.address if settings_obj else user.professional_address),
        "phone": (settings_obj.phone if settings_obj else "") or user.phone,
        "email": (settings_obj.email if settings_obj else "") or user.email,
        "professional_name": user.display_name or user.full_name,
        "professional_registration": professional_registration(user),
        "logo_data_uri": logo_data_uri,
    }


def get_payment_summary(user: User) -> str:
    """Texto curto com a forma de recebimento, para mensagens de cobrança."""

    settings_obj = PracticeSettings.objects.filter(user=user).first()
    if settings_obj is None:
        return ""
    lines: list[str] = []
    if settings_obj.pix_key:
        label = settings_obj.get_pix_key_type_display() if settings_obj.pix_key_type else "PIX"
        lines.append(f"PIX ({label}): {settings_obj.pix_key}")
    if settings_obj.bank_account:
        bank = " ".join(part for part in (settings_obj.bank_code, settings_obj.bank_name) if part)
        lines.append(
            f"Banco {bank} · Ag. {settings_obj.bank_agency} · Conta {settings_obj.bank_account}"
            + (f" · {settings_obj.account_holder_name}" if settings_obj.account_holder_name else "")
        )
    if settings_obj.payment_instructions:
        lines.append(settings_obj.payment_instructions)
    return "\n".join(lines)
