"""O que a página pública mostra além dos horários: contato, perfil, valor, perguntas e aviso de vaga.

Tudo aqui é opcional e desligado por padrão: a clínica ou o profissional escolhe mostrar.
"""

from __future__ import annotations

import logging
from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.scheduling.models import ClinicBookingPage, OnlineBookingInterest, OnlineBookingProfile
from apps.scheduling.services.booking_page import page_for, public_path
from apps.scheduling.services.online_booking import (
    MAX_DAYS_PER_QUERY,
    available_slots,
    booking_limits,
    profile_timezone,
    public_profiles,
)

logger = logging.getLogger(__name__)

FAQ_LIMIT = 8
QUESTION_MAX = 120
ANSWER_MAX = 600
PERIOD_HOURS = {
    OnlineBookingInterest.Period.MORNING: (0, 12),
    OnlineBookingInterest.Period.AFTERNOON: (12, 18),
    OnlineBookingInterest.Period.EVENING: (18, 24),
}


# --- Configuração -----------------------------------------------------------------


def clean_faq(value: Any) -> list[dict[str, str]]:
    if not isinstance(value, list):
        raise ValidationError({"faq": "Envie uma lista de perguntas."})
    if len(value) > FAQ_LIMIT:
        raise ValidationError({"faq": f"Use no máximo {FAQ_LIMIT} perguntas."})
    items = []
    for item in value:
        if not isinstance(item, dict):
            raise ValidationError({"faq": "Cada item precisa de pergunta e resposta."})
        question = str(item.get("question") or "").strip()
        answer = str(item.get("answer") or "").strip()
        if not question and not answer:
            continue
        if not question or not answer:
            raise ValidationError({"faq": "Cada pergunta precisa de uma resposta."})
        if len(question) > QUESTION_MAX or len(answer) > ANSWER_MAX:
            raise ValidationError({"faq": f"Pergunta até {QUESTION_MAX} letras e resposta até {ANSWER_MAX}."})
        items.append({"question": question, "answer": answer})
    return items


# --- Contato e perfil ---------------------------------------------------------------


def _address_line(address: dict) -> str:
    street = ", ".join(part for part in (address.get("street"), address.get("number")) if part)
    if street and address.get("complement"):
        street = f"{street}, {address['complement']}"
    city = " - ".join(part for part in (address.get("city"), address.get("state")) if part)
    return ", ".join(part for part in (street, address.get("district"), city) if part)


def public_contact(organization, page: ClinicBookingPage) -> dict[str, str] | None:
    if not page.show_contact:
        return None
    address = get_clinic_profile(organization).address or {}
    contact = {"phone": (organization.phone or "").strip(), "address": _address_line(address if isinstance(address, dict) else {})}
    return contact if contact["phone"] or contact["address"] else None


def _professional(profile: OnlineBookingProfile):
    membership = (
        OrganizationMembership.objects.filter(organization=profile.organization, user=profile.therapist)
        .select_related("professional_profile")
        .first()
    )
    return getattr(membership, "professional_profile", None) if membership else None


def session_price(profile: OnlineBookingProfile, professional=None) -> Decimal | None:
    """Valor de referência do profissional; zero ou vazio é "não informado"."""

    professional = professional if professional is not None else _professional(profile)
    for value in (getattr(professional, "default_session_value", None), getattr(profile.therapist, "default_session_value", None)):
        if value and value > 0:
            return Decimal(value)
    return None


def council_label(professional) -> str:
    kind = (professional.council_type or "").strip().upper()
    number = (professional.council_number or "").strip()
    region = (professional.council_region or "").strip()
    if not kind or not number:
        return ""
    return f"{kind} {region}/{number}" if region else f"{kind} {number}"


def public_therapist(profile: OnlineBookingProfile, page: ClinicBookingPage) -> dict[str, Any]:
    """Perfil só sai quando o profissional marca "mostrar meu perfil"; o valor, quando a clínica liga."""

    professional = _professional(profile)
    shown = bool(professional and professional.is_public)
    price = session_price(profile, professional) if page.show_price else None
    specialties = [str(item).strip()[:60] for item in (professional.specialties if shown else []) if str(item).strip()]
    return {
        "title": (professional.professional_title or "").strip() if shown else "",
        "council": council_label(professional) if shown else "",
        "specialties": specialties[:6],
        "bio": (professional.bio or "").strip()[:800] if shown else "",
        "has_photo": bool(shown and profile.therapist.avatar),
        "price": f"{price:.2f}" if price is not None else None,
    }


def public_photo(profile: OnlineBookingProfile):
    professional = _professional(profile)
    return profile.therapist.avatar if professional and professional.is_public else None


# --- Próximo horário ------------------------------------------------------------------


def next_slot(profile: OnlineBookingProfile, *, after, now=None):
    """Primeiro horário livre a partir de ``after``, até o alcance da agenda."""

    now = now or timezone.now()
    tz = profile_timezone(profile)
    _, max_days_ahead = booking_limits(profile)
    last_day = now.astimezone(tz).date() + timedelta(days=max_days_ahead)
    day = max(after, now.astimezone(tz).date())
    while day <= last_day:
        slots = available_slots(profile, start_date=day, days=MAX_DAYS_PER_QUERY, now=now)
        if slots:
            return slots[0]
        day += timedelta(days=MAX_DAYS_PER_QUERY)
    return None


# --- Aviso de vaga ---------------------------------------------------------------------


@transaction.atomic
def add_interest(*, profile: OnlineBookingProfile, full_name: str, email: str, phone: str, period: str, modality: str):
    """Um pedido de aviso por pessoa e profissional: pedir de novo só atualiza o que existe."""

    if modality and modality not in profile.modalities:
        raise ValidationError({"modality": "Modalidade indisponível para este profissional."})
    email = email.strip().lower()
    interest = (
        OnlineBookingInterest.objects.select_for_update()
        .filter(organization=profile.organization, therapist=profile.therapist, email=email, status=OnlineBookingInterest.Status.WAITING)
        .first()
    )
    values = {"full_name": full_name.strip(), "phone": "".join(ch for ch in phone if ch.isdigit())[:20], "period": period, "modality": modality}
    if interest is None:
        return OnlineBookingInterest.objects.create(organization=profile.organization, therapist=profile.therapist, email=email, **values)
    for name, value in values.items():
        setattr(interest, name, value)
    interest.save()
    return interest


def interests_visible_to(*, organization, membership, user):
    queryset = OnlineBookingInterest.objects.filter(organization=organization).select_related("therapist")
    if is_limited(membership, "scheduling"):
        queryset = queryset.filter(therapist=user)
    return queryset


def _fits(interest: OnlineBookingInterest, start, modality: str, tz) -> bool:
    if interest.modality and modality and interest.modality != modality:
        return False
    hours = PERIOD_HOURS.get(interest.period)
    return hours is None or hours[0] <= start.astimezone(tz).hour < hours[1]


def notify_interests(appointment) -> int:
    """Uma sessão futura foi cancelada: avisa quem pediu aviso para esse profissional e período."""

    from apps.communications.models import Communication
    from apps.communications.services.creation import create_communication
    from apps.scheduling.services.online_booking import _greeting

    if appointment.start_time <= timezone.now():
        return 0
    organization = appointment.organization
    page = page_for(organization)
    profile = public_profiles(organization).filter(therapist=appointment.therapist).first()
    if profile is None or not page.is_enabled:
        return 0
    tz = profile_timezone(profile)
    link = f"{settings.FRONTEND_URL.rstrip('/')}{public_path(organization, page)}"
    clinic = organization.name or "a clínica"
    sent = 0
    waiting = OnlineBookingInterest.objects.filter(
        organization=organization, therapist=appointment.therapist, status=OnlineBookingInterest.Status.WAITING
    )
    for interest in waiting:
        if not _fits(interest, appointment.start_time, appointment.modality, tz):
            continue
        body = (
            f"{_greeting(interest.full_name)}\n\nAbriu um horário com {profile.therapist.full_name} em {clinic}. "
            f"Quem marcar primeiro fica com ele:\n\n{link}\n\n"
            "Este é o único aviso que você recebe deste pedido. Se não servir, peça outro aviso na mesma página."
        )
        try:
            with transaction.atomic():
                create_communication(
                    owner=appointment.therapist,
                    created_by=None,
                    channel=Communication.Channel.EMAIL,
                    category=Communication.Category.PATIENT_MESSAGE,
                    organization=organization,
                    subject="Abriu um horário",
                    body=body,
                    idempotency_key=f"online-booking-interest:{interest.pk}",
                    source_event="agenda.online_booking_interest",
                    source_object_type=OnlineBookingInterest._meta.label,
                    source_object_id=str(interest.pk),
                    booking_interest=interest,
                )
                interest.status = OnlineBookingInterest.Status.NOTIFIED
                interest.notified_at = timezone.now()
                interest.save(update_fields=["status", "notified_at", "updated_at"])
            sent += 1
        except Exception as exc:  # canal desligado, limite do plano etc.: o pedido continua esperando
            logger.info("online_booking_interest_skipped", extra={"reason": exc.__class__.__name__})
    return sent
