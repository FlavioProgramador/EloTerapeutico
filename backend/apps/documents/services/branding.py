"""Identidade visual dos documentos: validação, variáveis e casos de uso."""

from __future__ import annotations

import base64
import io
import logging
import re
import uuid
from typing import Any

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.documents.models import DocumentBranding
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.organizations.services.audit import audit_organization_action
from apps.users.services.settings import MAX_LOGO_BYTES, format_address, validate_image_upload

logger = logging.getLogger(__name__)

DEFAULT_CONFIG: dict[str, Any] = {
    "logo_position": "left",
    "logo_source": "clinic",
    "logo_height": 20,
    "title": "",
    "show_address": True,
    "show_phone": True,
    "header_lines": [],
    "header_color": "#1E1E3C",
    "header_band": False,
    "header_band_color": "#EEF0F7",
    "header_divider": True,
    "header_divider_color": "#C8C8DC",
    "title_color": "#1E1E3C",
    "font": "sans",
    "footer_lines": [],
    "footer_align": "center",
    "footer_color": "#646478",
    "footer_divider": True,
    "footer_divider_color": "#C8C8DC",
    "page_numbers": False,
}
CHOICES = {
    "logo_position": ("left", "center", "right", "none"),
    "logo_source": ("clinic", "own"),
    "font": ("sans", "serif"),
    "footer_align": ("left", "center", "right"),
}
MAX_LINES = {"header_lines": 4, "footer_lines": 3}
MAX_LINE_LENGTH = 160
LOGO_HEIGHT = (10, 40)
COLOR = re.compile(r"#[0-9A-Fa-f]{6}")
VARIABLE = re.compile(r"\{([a-z_]+)\}")
HEADER_VARIABLES = ("clinica", "razao_social", "cnpj", "endereco", "telefone", "data")
PAGE_VARIABLES = ("pagina", "total_paginas")
FOOTER_VARIABLES = (*HEADER_VARIABLES, *PAGE_VARIABLES)


def config_of(branding: DocumentBranding) -> dict[str, Any]:
    """Configuração completa: campos que ainda não existiam ao salvar usam o padrão."""

    saved = branding.config if isinstance(branding.config, dict) else {}
    return {**DEFAULT_CONFIG, **{key: value for key, value in saved.items() if key in DEFAULT_CONFIG}}


def _clean_text(value: Any, allowed: tuple[str, ...], *, limit: int) -> str:
    if not isinstance(value, str):
        raise ValidationError("Use só texto.")
    text = " ".join(value.split())
    if len(text) > limit:
        raise ValidationError(f"Use até {limit} caracteres.")
    unknown = sorted({name for name in VARIABLE.findall(text) if name not in allowed})
    if unknown:
        raise ValidationError("Variável não disponível aqui: " + ", ".join(f"{{{name}}}" for name in unknown))
    return text


def _clean_lines(name: str, value: Any) -> list[str]:
    if not isinstance(value, list) or len(value) > MAX_LINES[name]:
        raise ValidationError(f"Use até {MAX_LINES[name]} linhas.")
    allowed = HEADER_VARIABLES if name == "header_lines" else FOOTER_VARIABLES
    lines = [_clean_text(item, allowed, limit=MAX_LINE_LENGTH) for item in value]
    return [line for line in lines if line]


def _clean_value(name: str, value: Any) -> Any:
    default = DEFAULT_CONFIG[name]
    if name in CHOICES:
        if value not in CHOICES[name]:
            raise ValidationError("Opção inválida.")
        return value
    if name in MAX_LINES:
        return _clean_lines(name, value)
    if name == "title":
        return _clean_text(value, HEADER_VARIABLES, limit=120)
    if name == "logo_height":
        # bool é int em Python; aqui não vale.
        if isinstance(value, bool) or not isinstance(value, int) or not LOGO_HEIGHT[0] <= value <= LOGO_HEIGHT[1]:
            raise ValidationError(f"De {LOGO_HEIGHT[0]} a {LOGO_HEIGHT[1]} mm.")
        return value
    if isinstance(default, bool):
        if not isinstance(value, bool):
            raise ValidationError("Use verdadeiro ou falso.")
        return value
    if not isinstance(value, str) or not COLOR.fullmatch(value):
        raise ValidationError("Use uma cor no formato #RRGGBB.")
    return value.upper()


def clean_config(data: dict[str, Any], *, base: dict[str, Any] | None = None) -> dict[str, Any]:
    """Só campos conhecidos, com tipo e formato conferidos. Nada aqui vira CSS ou HTML sem passar por isto."""

    config = dict(base or DEFAULT_CONFIG)
    errors: dict[str, list[str]] = {}
    for name, value in data.items():
        if name not in DEFAULT_CONFIG:
            continue
        try:
            config[name] = _clean_value(name, value)
        except ValidationError as exc:
            errors[name] = exc.messages
    if errors:
        raise ValidationError(errors)
    return config


def branding_variables(organization) -> dict[str, str]:
    address = get_clinic_profile(organization).address
    return {
        "clinica": organization.name,
        "razao_social": organization.legal_name or organization.name,
        "cnpj": organization.document,
        "endereco": format_address(address),
        "telefone": organization.phone,
        "data": timezone.localdate().strftime("%d/%m/%Y"),
    }


def logo_field(branding: DocumentBranding, config: dict[str, Any]):
    if config["logo_source"] == "own":
        return branding.logo
    return get_clinic_profile(branding.organization).logo


def logo_data_uri(branding: DocumentBranding, config: dict[str, Any]) -> str:
    """Logo embutida, reduzida e sem metadados: o PDF não depende de arquivo nem de rede."""

    if config["logo_position"] == "none":
        return ""
    field = logo_field(branding, config)
    if not field:
        return ""
    from PIL import Image

    try:
        with field.open("rb") as handle, Image.open(handle) as image:
            image.thumbnail((1200, 600))
            output = io.BytesIO()
            image.convert("RGBA").save(output, format="PNG")
    except (OSError, ValueError, Image.DecompressionBombError) as exc:
        # Arquivo perdido não impede a emissão do documento.
        logger.warning("document_logo_unavailable", extra={"reason": exc.__class__.__name__})
        return ""
    return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode()


def _audit(*, branding: DocumentBranding, actor, operation: str, request) -> None:
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=branding.organization,
        request=request,
        metadata={"operation": operation},
    )


def _locked(organization) -> DocumentBranding:
    branding, _ = DocumentBranding.objects.select_for_update().get_or_create(organization=organization)
    return branding


@transaction.atomic
def save_branding(*, actor, organization, data: dict[str, Any], request=None) -> DocumentBranding:
    branding = _locked(organization)
    branding.config = clean_config(data, base=config_of(branding))
    branding.is_active = True
    branding.save(update_fields=["config", "is_active", "updated_at"])
    _audit(branding=branding, actor=actor, operation="document_branding_updated", request=request)
    return branding


@transaction.atomic
def reset_branding(*, actor, organization, request=None) -> DocumentBranding:
    """Volta ao layout padrão. A logo própria fica guardada para uma próxima vez."""

    branding = _locked(organization)
    branding.config = {}
    branding.is_active = False
    branding.save(update_fields=["config", "is_active", "updated_at"])
    _audit(branding=branding, actor=actor, operation="document_branding_reset", request=request)
    return branding


def _delete_file(storage, name: str) -> None:
    try:
        storage.delete(name)
    except OSError:
        logger.warning("document_logo_cleanup_failed")


@transaction.atomic
def save_logo(*, actor, organization, upload, request=None) -> DocumentBranding:
    extension = validate_image_upload(upload, max_bytes=MAX_LOGO_BYTES)
    branding = _locked(organization)
    storage, old = branding.logo.storage, branding.logo.name
    branding.logo.save(f"documents-{branding.pk}-{uuid.uuid4().hex}.{extension}", upload, save=False)
    branding.save(update_fields=["logo", "updated_at"])
    if old:
        transaction.on_commit(lambda: _delete_file(storage, old))
    _audit(branding=branding, actor=actor, operation="document_logo_updated", request=request)
    return branding


@transaction.atomic
def remove_logo(*, actor, organization, request=None) -> DocumentBranding:
    branding = _locked(organization)
    storage, old = branding.logo.storage, branding.logo.name
    branding.logo = None
    branding.save(update_fields=["logo", "updated_at"])
    if old:
        transaction.on_commit(lambda: _delete_file(storage, old))
        _audit(branding=branding, actor=actor, operation="document_logo_removed", request=request)
    return branding
