"""Página pública de agendamento: configuração, endereço, imagens e código de verificação."""

from __future__ import annotations

import logging
import secrets
import uuid
from datetime import timedelta
from typing import Any

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from apps.organizations.models import Organization, OrganizationMembership
from apps.organizations.permissions import practicing_q
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.organizations.services.audit import audit_organization_action
from apps.scheduling.models import BookingPageVisit, BookingVerification, ClinicBookingPage, OnlineBookingProfile
from apps.users.services.settings import validate_image_upload

logger = logging.getLogger(__name__)
IMAGE_LIMITS = {"logo": 2 * 1024 * 1024, "banner": 5 * 1024 * 1024}
CODE_MINUTES = 10
MAX_ATTEMPTS = 5
RESEND_SECONDS = 60
MAX_CODES_PER_PHONE_HOUR = 5
MAX_CODES_PER_CLINIC_DAY = 200


# --- Configuração -----------------------------------------------------------------


def page_for(organization) -> ClinicBookingPage:
    """A salva ou os padrões em memória (não grava nada)."""

    return ClinicBookingPage.objects.filter(organization=organization).first() or ClinicBookingPage(
        organization=organization
    )


def public_path(organization, page: ClinicBookingPage | None = None) -> str:
    page = page or page_for(organization)
    return f"/agendar/{page.slug or organization.slug}"


def organization_by_slug(slug: str) -> Organization | None:
    """O endereço da organização vale primeiro: um endereço próprio nunca toma o lugar dele."""

    active = Organization.objects.filter(status=Organization.Status.ACTIVE)
    return active.filter(slug=slug).first() or active.filter(booking_page__slug=slug).first()


def _clean_slug(organization, value: str) -> str | None:
    value = value.strip().lower()
    if not value or value == organization.slug:
        return None
    if len(value) < 3:
        raise ValidationError({"slug": "Use ao menos 3 caracteres."})
    taken = (
        Organization.objects.filter(slug=value).exclude(pk=organization.pk).exists()
        or ClinicBookingPage.objects.filter(slug=value).exclude(organization=organization).exists()
    )
    if taken:
        raise ValidationError({"slug": "Este endereço já está em uso. Escolha outro."})
    return value


def _audit(*, organization, actor, fields, request) -> None:
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=organization,
        request=request,
        metadata={"operation": "booking_page_updated", "changed_fields": ",".join(sorted(fields))[:400]},
    )


def _locked(organization) -> ClinicBookingPage:
    page, _ = ClinicBookingPage.objects.select_for_update().get_or_create(organization=organization)
    return page


@transaction.atomic
def save_page(*, organization, actor, data: dict[str, Any], request=None) -> ClinicBookingPage:
    from apps.communications.services.whatsapp import otp_ready

    # Trava a organização: dois pedidos não criam a página ao mesmo tempo.
    organization = Organization.objects.select_for_update().get(pk=organization.pk)
    page = _locked(organization)
    if "slug" in data:
        data = {**data, "slug": _clean_slug(organization, data["slug"] or "")}
    if data.get("require_verification") and not page.require_verification and not otp_ready(organization):
        raise ValidationError(
            {"require_verification": "Conecte o WhatsApp e informe o modelo de código em Configurações, WhatsApp."}
        )
    for name, value in data.items():
        setattr(page, name, value)
    page.full_clean()
    page.save()
    _audit(organization=organization, actor=actor, fields=data, request=request)
    return page


def _delete_file(storage, name: str) -> None:
    try:
        storage.delete(name)
    except OSError:
        logger.warning("booking_image_cleanup_failed")


@transaction.atomic
def save_image(*, organization, actor, kind: str, upload, request=None) -> ClinicBookingPage:
    extension = validate_image_upload(upload, max_bytes=IMAGE_LIMITS[kind])
    page = _locked(organization)
    field = getattr(page, kind)
    storage, old = field.storage, field.name
    field.save(f"{kind}-{page.pk}-{uuid.uuid4().hex}.{extension}", upload, save=False)
    page.save(update_fields=[kind, "updated_at"])
    if old:
        transaction.on_commit(lambda: _delete_file(storage, old))
    _audit(organization=organization, actor=actor, fields=[kind], request=request)
    return page


@transaction.atomic
def remove_image(*, organization, actor, kind: str, request=None) -> ClinicBookingPage:
    page = _locked(organization)
    field = getattr(page, kind)
    storage, old = field.storage, field.name
    setattr(page, kind, None)
    page.save(update_fields=[kind, "updated_at"])
    if old:
        transaction.on_commit(lambda: _delete_file(storage, old))
    _audit(organization=organization, actor=actor, fields=[kind], request=request)
    return page


def public_image(organization, kind: str):
    """Logo da página, ou a da clínica se não houver outra; banner só o da página."""

    page = page_for(organization)
    if kind == "banner":
        return page.banner
    return page.logo or get_clinic_profile(organization).logo


def professionals(organization) -> list[dict[str, Any]]:
    members = (
        OrganizationMembership.objects.filter(
            practicing_q(), organization=organization, status=OrganizationMembership.Status.ACTIVE
        )
        .select_related("user")
        .order_by("user__full_name")
    )
    profiles = {
        profile.therapist_id: profile
        for profile in OnlineBookingProfile.objects.filter(organization=organization).prefetch_related("windows")
    }
    rows = []
    for member in members:
        profile = profiles.get(member.user_id)
        is_open = bool(profile and profile.is_enabled and profile.windows.all())
        rows.append(
            {
                "id": member.user_id,
                "name": member.user.full_name,
                "is_open": is_open,
                "is_listed": profile.is_listed if profile else True,
            }
        )
    return rows


@transaction.atomic
def set_listed(*, organization, actor, therapist_id: int, listed: bool, request=None) -> None:
    """Mostra ou esconde um profissional. Não abre a agenda de ninguém: isso é de cada um."""

    profile = (
        OnlineBookingProfile.objects.select_for_update()
        .filter(organization=organization, therapist_id=therapist_id)
        .first()
    )
    if profile is None:
        raise ValidationError({"detail": "Este profissional ainda não configurou a agenda online."})
    profile.is_listed = listed
    profile.save(update_fields=["is_listed", "updated_at"])
    _audit(organization=organization, actor=actor, fields=["is_listed"], request=request)


def record_visit(organization, *, ip: str, user_agent: str) -> None:
    """Conta uma visita. Falhar aqui nunca impede a página de abrir."""

    from django.db.models import F

    day = timezone.localdate()
    visitor = salted_hmac(
        "apps.scheduling.booking.visit", f"{organization.pk}:{day.isoformat()}:{ip}:{user_agent[:200]}", algorithm="sha256"
    ).hexdigest()
    try:
        _, created = BookingPageVisit.objects.get_or_create(organization=organization, day=day, visitor=visitor)
        if not created:
            BookingPageVisit.objects.filter(organization=organization, day=day, visitor=visitor).update(count=F("count") + 1)
    except Exception:  # noqa: BLE001 - contagem é acessória
        logger.warning("booking_visit_not_recorded")


# --- Código de verificação --------------------------------------------------------


def _digest(organization, *parts: str) -> str:
    return salted_hmac("apps.scheduling.booking", ":".join([str(organization.pk), *parts]), algorithm="sha256").hexdigest()


def _phone(value: str) -> str:
    from apps.communications.services.privacy import normalize_phone

    return normalize_phone(value)


@transaction.atomic
def _issue_code(organization, phone: str) -> str:
    # Uma clínica por vez: os limites abaixo não passam com pedidos simultâneos.
    Organization.objects.select_for_update().filter(pk=organization.pk).exists()
    now = timezone.now()
    phone_hash = _digest(organization, phone)
    recent = BookingVerification.objects.filter(organization=organization, phone_hash=phone_hash)
    if recent.filter(created_at__gt=now - timedelta(seconds=RESEND_SECONDS)).exists():
        raise ValidationError("Aguarde um minuto para pedir outro código.")
    if recent.filter(created_at__gt=now - timedelta(hours=1)).count() >= MAX_CODES_PER_PHONE_HOUR:
        raise ValidationError("Muitos códigos para este número. Tente de novo mais tarde.")
    today = BookingVerification.objects.filter(organization=organization, created_at__gt=now - timedelta(days=1))
    if today.count() >= MAX_CODES_PER_CLINIC_DAY:
        logger.warning("booking_code_daily_limit", extra={"organization_id": str(organization.pk)})
        raise ValidationError("Não foi possível enviar o código agora. Fale com a clínica.")
    # Códigos antigos não servem mais; os vencidos há um dia são apagados.
    BookingVerification.objects.filter(organization=organization, expires_at__lt=now - timedelta(days=1)).delete()
    recent.filter(used_at__isnull=True).update(expires_at=now)
    code = f"{secrets.randbelow(1_000_000):06d}"
    BookingVerification.objects.create(
        organization=organization,
        phone_hash=phone_hash,
        code_hash=_digest(organization, phone, code),
        expires_at=now + timedelta(minutes=CODE_MINUTES),
    )
    return code


def request_code(organization, phone: str) -> None:
    from apps.communications.services.whatsapp import otp_ready, send_verification_code

    phone = _phone(phone)
    if not phone:
        raise ValidationError("Informe um telefone com DDD.")
    if not page_for(organization).require_verification or not otp_ready(organization):
        raise ValidationError("A verificação por WhatsApp não está disponível agora.")
    # O envio acontece fora da transação: uma falha da Meta não segura a trava.
    code = _issue_code(organization, phone)
    send_verification_code(organization=organization, phone=phone, code=code)


def check_code(organization, phone: str, code: str) -> int:
    """Confere o código e devolve o registro a consumir. Cada erro conta, mesmo com o pedido recusado."""

    phone = _phone(phone)
    with transaction.atomic():
        row = (
            BookingVerification.objects.select_for_update()
            .filter(
                organization=organization,
                phone_hash=_digest(organization, phone),
                used_at__isnull=True,
                expires_at__gt=timezone.now(),
            )
            .order_by("-created_at", "-pk")
            .first()
        )
        valid = False
        if row is not None and row.attempts < MAX_ATTEMPTS:
            valid = constant_time_compare(row.code_hash, _digest(organization, phone, code.strip()))
            if not valid:
                row.attempts += 1
                row.save(update_fields=["attempts"])
    if row is None or not valid:
        raise ValidationError({"code": "Código inválido ou vencido. Confira ou peça outro."})
    return row.pk


def consume_code(pk: int) -> None:
    """Uso único: dois pedidos com o mesmo código não passam juntos."""

    if not BookingVerification.objects.filter(pk=pk, used_at__isnull=True).update(used_at=timezone.now()):
        raise ValidationError({"code": "Este código já foi usado. Peça outro."})
