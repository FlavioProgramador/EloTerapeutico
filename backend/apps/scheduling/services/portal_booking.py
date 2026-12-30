"""Marcação de sessão pelo portal: o agendamento online, para quem já é paciente e já entrou.

A grade, a antecedência e a aprovação são as mesmas da página pública. A diferença é que o
paciente vem da sessão do portal, então não há dados para digitar nem correspondência a fazer.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta

from django.core.exceptions import ValidationError
from django.db.models import Q
from django.utils import timezone

from apps.scheduling.models import Appointment, OnlineBookingProfile, OnlineBookingRequest
from apps.scheduling.services.booking_public import next_slot
from apps.scheduling.services.online_booking import (
    available_slots,
    booking_limits,
    confirms_alone,
    create_request,
    profile_timezone,
    public_profiles,
)

DAYS_PER_PAGE = 7
MAX_PENDING = 2
MAX_PER_DAY = 4
DECLINED_VISIBLE_DAYS = 7

Status = OnlineBookingRequest.Status


def portal_profile(patient) -> OnlineBookingProfile | None:
    """A agenda aberta de quem atende o paciente; sem ela, o portal não oferece marcação."""

    if not patient.is_active:
        return None
    return public_profiles(patient.organization).filter(therapist_id=patient.therapist_id).first()


def booking_overview(patient) -> dict[str, object] | None:
    profile = portal_profile(patient)
    if profile is None:
        return None
    return {
        "therapist": profile.therapist.full_name,
        "minutes": profile.session_minutes,
        "modalities": profile.modalities,
        "confirms_alone": confirms_alone(profile),
    }


def booking_requests(patient) -> list[dict[str, object]]:
    """Pedidos à espera da clínica e recusas recentes. O confirmado já aparece como sessão."""

    now = timezone.now()
    rows = OnlineBookingRequest.objects.filter(
        Q(status=Status.PENDING, start_time__gt=now)
        | Q(status=Status.DECLINED, decided_at__gte=now - timedelta(days=DECLINED_VISIBLE_DAYS)),
        organization=patient.organization,
        patient=patient,
    ).select_related("therapist")
    return [
        {
            "id": item.pk,
            "start_time": item.start_time,
            "therapist": item.therapist.full_name,
            "modality_display": item.get_modality_display(),
            "status": item.status,
            "decline_reason": item.decline_reason if item.status == Status.DECLINED else "",
        }
        for item in rows.order_by("start_time")[:10]
    ]


def _own_sessions(patient, start: datetime, end: datetime) -> list[tuple[datetime, datetime]]:
    """Sessões do paciente com qualquer profissional: ele não pode estar em dois lugares."""

    return list(
        Appointment.objects.filter(
            organization=patient.organization,
            patient=patient,
            status__in=(Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED),
            start_time__lt=end,
            end_time__gt=start,
        ).values_list("start_time", "end_time")
    )


def portal_slots(patient, *, start: date) -> dict[str, object]:
    profile = portal_profile(patient)
    if profile is None:
        raise ValidationError("A marcação pelo portal não está disponível. Fale com a clínica.")
    slots = available_slots(profile, start_date=start, days=DAYS_PER_PAGE)
    if slots:
        busy = _own_sessions(patient, slots[0].start, slots[-1].end)
        slots = [slot for slot in slots if not any(a < slot.end and b > slot.start for a, b in busy)]
    upcoming = None if slots else next_slot(profile, after=start + timedelta(days=DAYS_PER_PAGE))
    zone = profile_timezone(profile)
    return {
        "start": start,
        "last_day": timezone.now().astimezone(zone).date() + timedelta(days=booking_limits(profile)[1]),
        "slots": [slot.start for slot in slots],
        "next": upcoming.start.astimezone(zone).date() if upcoming else None,
    }


def book_from_portal(patient, *, start: datetime, modality: str, message: str = "") -> OnlineBookingRequest:
    profile = portal_profile(patient)
    if profile is None:
        raise ValidationError("A marcação pelo portal não está disponível. Fale com a clínica.")
    mine = OnlineBookingRequest.objects.filter(organization=patient.organization, patient=patient)
    now = timezone.now()
    if mine.filter(status=Status.PENDING, start_time__gt=now).count() >= MAX_PENDING:
        raise ValidationError("Você já tem pedidos esperando resposta. Aguarde a clínica responder.")
    if mine.filter(created_at__gt=now - timedelta(days=1)).count() >= MAX_PER_DAY:
        raise ValidationError("Você já marcou várias sessões hoje. Para marcar mais, fale com a clínica.")
    if _own_sessions(patient, start, start + timedelta(minutes=profile.session_minutes)):
        raise ValidationError("Você já tem uma sessão neste horário.")
    return create_request(
        profile=profile,
        start=start,
        modality=modality,
        # O cadastro aceita nome maior que o do pedido.
        full_name=patient.full_name[:160],
        email=patient.email,
        phone=patient.phone or patient.whatsapp or "",
        message=message,
        patient=patient,
    )
