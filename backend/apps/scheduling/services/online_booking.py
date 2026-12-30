"""Agendamento online pelo paciente: horários livres, pedidos, confirmação e recusa.

Regras:
- os horários saem da grade do terapeuta, menos sessões ativas, bloqueios e
  pedidos ainda pendentes (o pedido segura o horário enquanto espera);
- o pedido só vira ``Appointment`` por ``create_appointment``, que trava o
  terapeuta, valida a organização e recusa conflito;
- a resposta pública nunca diz se o e-mail ou telefone já é de um paciente.
"""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from apps.billing.services.features import enforce_patient_limit, plan_lacks_feature
from apps.billing.services.restrictions import PlanRestriction
from apps.organizations.models import Organization, OrganizationMembership
from apps.organizations.permissions import is_limited, practicing_q
from apps.organizations.selectors.clinic import closed_days
from apps.patients.models import Patient
from apps.patients.services.cpf import cpf_in_use
from apps.scheduling.models import (
    Appointment,
    ClinicBookingPage,
    OnlineBookingProfile,
    OnlineBookingRequest,
    OnlineBookingWindow,
    ScheduleBlock,
)
from apps.scheduling.services.booking_page import consume_code, page_for

logger = logging.getLogger(__name__)

MAX_DAYS_PER_QUERY = 14


@dataclass(frozen=True)
class Slot:
    start: datetime
    end: datetime


# --- Perfil ---------------------------------------------------------------------


def profile_timezone_for(therapist) -> ZoneInfo:
    """Fuso do consultório do terapeuta (configurações), ou o do sistema."""

    practice = getattr(therapist, "practice_settings", None)
    name = getattr(practice, "timezone", "") or settings.TIME_ZONE
    try:
        return ZoneInfo(name)
    except Exception:  # fuso inválido salvo nas configurações
        return ZoneInfo(settings.TIME_ZONE)


def profile_timezone(profile: OnlineBookingProfile) -> ZoneInfo:
    """Fuso da clínica; o do terapeuta só vale se o da clínica for inválido."""

    try:
        return ZoneInfo(profile.organization.timezone)
    except Exception:
        return profile_timezone_for(profile.therapist)


def can_offer_booking(*, organization, user) -> bool:
    return OrganizationMembership.objects.filter(
        practicing_q(),
        organization=organization,
        user=user,
        status=OrganizationMembership.Status.ACTIVE,
    ).exists()


@transaction.atomic
def save_profile(*, organization, therapist, data: dict, windows: list[dict]) -> OnlineBookingProfile:
    if not can_offer_booking(organization=organization, user=therapist):
        raise ValidationError("Só profissionais da organização podem abrir agendamento online.")
    profile, _ = OnlineBookingProfile.objects.select_for_update().get_or_create(
        organization=organization, therapist=therapist
    )
    for field, value in data.items():
        setattr(profile, field, value)
    profile.full_clean()
    if profile.is_enabled and not windows:
        raise ValidationError({"windows": "Inclua ao menos uma faixa de horário para abrir o agendamento."})
    profile.save()
    profile.windows.all().delete()
    OnlineBookingWindow.objects.bulk_create(
        [OnlineBookingWindow(profile=profile, **window) for window in windows]
    )
    return profile


def public_profiles(organization: Organization):
    """Terapeutas com agendamento aberto e vínculo ativo (quem saiu da equipe some da página)."""

    active_therapists = OrganizationMembership.objects.filter(
        practicing_q(), organization=organization, status=OrganizationMembership.Status.ACTIVE
    ).values("user_id")
    if not page_for(organization).is_enabled:
        return OnlineBookingProfile.objects.none()
    return (
        OnlineBookingProfile.objects.filter(
            organization=organization, is_enabled=True, is_listed=True, therapist_id__in=active_therapists
        )
        .filter(windows__isnull=False)
        .distinct()
        .select_related("therapist", "therapist__practice_settings")
        .order_by("therapist__full_name")
    )


def booking_limits(profile: OnlineBookingProfile) -> tuple[int, int]:
    """Antecedência e alcance: vale o mais restrito entre o profissional e a clínica."""

    page = page_for(profile.organization)
    return (
        max(profile.min_notice_hours, page.min_notice_hours or 0),
        min(profile.max_days_ahead, page.max_days_ahead or profile.max_days_ahead),
    )


def confirms_alone(profile: OnlineBookingProfile) -> bool:
    page = page_for(profile.organization)
    if page.confirmation == ClinicBookingPage.Confirmation.PROFESSIONAL:
        return profile.confirmation_mode == OnlineBookingProfile.ConfirmationMode.AUTOMATIC
    return page.confirmation == ClinicBookingPage.Confirmation.AUTOMATIC


# --- Horários livres --------------------------------------------------------------


def _busy_intervals(profile: OnlineBookingProfile, start: datetime, end: datetime, *, exclude_request=None):
    buffer = timedelta(minutes=profile.buffer_minutes)
    appointments = Appointment.objects.filter(
        organization=profile.organization,
        therapist=profile.therapist,
        status__in=(Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED),
        start_time__lt=end + buffer,
        end_time__gt=start - buffer,
    ).values_list("start_time", "end_time")
    blocks = ScheduleBlock.objects.filter(
        organization=profile.organization,
        therapist=profile.therapist,
        is_active=True,
        start_time__lt=end,
        end_time__gt=start,
    ).values_list("start_time", "end_time")
    pending = OnlineBookingRequest.objects.filter(
        organization=profile.organization,
        therapist=profile.therapist,
        status=OnlineBookingRequest.Status.PENDING,
        start_time__lt=end + buffer,
        end_time__gt=start - buffer,
    )
    if exclude_request is not None:
        pending = pending.exclude(pk=exclude_request.pk)
    busy = [(a - buffer, b + buffer) for a, b in appointments]
    busy += list(blocks)
    busy += [(a - buffer, b + buffer) for a, b in pending.values_list("start_time", "end_time")]
    return busy


def available_slots(
    profile: OnlineBookingProfile, *, start_date: date, days: int = 7, now: datetime | None = None
) -> list[Slot]:
    """Horários livres de ``start_date`` por ``days`` dias, respeitando antecedência e alcance."""

    now = now or timezone.now()
    tz = profile_timezone(profile)
    days = max(1, min(days, MAX_DAYS_PER_QUERY))
    today = now.astimezone(tz).date()
    min_notice_hours, max_days_ahead = booking_limits(profile)
    first_day = max(start_date, today)
    last_day = min(start_date + timedelta(days=days - 1), today + timedelta(days=max_days_ahead))
    if last_day < first_day:
        return []
    earliest = now + timedelta(hours=min_notice_hours)
    session = timedelta(minutes=profile.session_minutes)
    step = session + timedelta(minutes=profile.buffer_minutes)

    windows: dict[int, list[OnlineBookingWindow]] = {}
    for window in profile.windows.all():
        windows.setdefault(window.weekday, []).append(window)

    range_start = datetime.combine(first_day, datetime.min.time(), tzinfo=tz)
    range_end = datetime.combine(last_day + timedelta(days=1), datetime.min.time(), tzinfo=tz)
    busy = _busy_intervals(profile, range_start, range_end)

    closed = closed_days(
        profile.organization, [first_day + timedelta(days=offset) for offset in range((last_day - first_day).days + 1)]
    )
    slots: list[Slot] = []
    day = first_day
    while day <= last_day:
        if day in closed:
            day += timedelta(days=1)
            continue
        for window in windows.get(day.weekday(), []):
            cursor = datetime.combine(day, window.start_time, tzinfo=tz)
            window_end = datetime.combine(day, window.end_time, tzinfo=tz)
            while cursor + session <= window_end:
                end = cursor + session
                if cursor >= earliest and not any(b0 < end and b1 > cursor for b0, b1 in busy):
                    slots.append(Slot(cursor, end))
                cursor += step
        day += timedelta(days=1)
    return slots


def _slot_is_free(profile: OnlineBookingProfile, start: datetime, *, exclude_request=None) -> bool:
    tz = profile_timezone(profile)
    local_day = start.astimezone(tz).date()
    for slot in available_slots(profile, start_date=local_day, days=1):
        if slot.start == start:
            return True
    # Remarcação do próprio pedido (aprovar não deve chocar com ele mesmo).
    if exclude_request is not None:
        end = start + timedelta(minutes=profile.session_minutes)
        return not any(
            b0 < end and b1 > start
            for b0, b1 in _busy_intervals(profile, start, end, exclude_request=exclude_request)
        )
    return False


# --- Pedido público -------------------------------------------------------------


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value or "")


def _match_patient(organization, *, email: str, phone: str, cpf: str = ""):
    """Paciente da organização com o mesmo e-mail ou telefone (o resultado nunca volta ao público)."""

    if cpf:
        # O CPF identifica melhor que o telefone, que famílias costumam dividir.
        found = Patient.objects.filter(organization=organization, cpf=cpf).first()
        if found is not None:
            return found
    query = Q()
    if email:
        query |= Q(email__iexact=email)
    digits = _digits(phone)
    if len(digits) >= 10:
        query |= Q(phone__endswith=digits[-9:]) | Q(whatsapp__endswith=digits[-9:])
    if not query:
        return None
    return Patient.objects.filter(organization=organization).filter(query).order_by("pk").first()


def create_request(
    *, profile: OnlineBookingProfile, start: datetime, modality: str, full_name: str, email: str, phone: str, message: str,
    cpf: str = "", verification: int | None = None, policy_accepted: bool = False, whatsapp_reminders: bool = False,
    patient: Patient | None = None,
) -> OnlineBookingRequest:
    """``patient`` só vem do portal, onde a pessoa já entrou; na página pública ele é procurado."""

    from apps.users.models import User

    if modality not in profile.modalities:
        raise ValidationError({"modality": "Modalidade indisponível para este profissional."})
    with transaction.atomic():
        # Mesmo cadeado de ``create_appointment``: dois pedidos para o mesmo horário não passam juntos.
        User.objects.select_for_update().get(pk=profile.therapist_id)
        if not _slot_is_free(profile, start):
            raise ValidationError({"start": "Este horário acabou de ser ocupado. Escolha outro."})
        booking = OnlineBookingRequest.objects.create(
            organization=profile.organization,
            profile=profile,
            therapist=profile.therapist,
            start_time=start,
            end_time=start + timedelta(minutes=profile.session_minutes),
            modality=modality,
            full_name=full_name.strip(),
            email=email.strip().lower(),
            phone=_digits(phone),
            message=message.strip(),
            cpf=cpf,
            phone_verified=verification is not None,
            whatsapp_reminders=whatsapp_reminders,
            policy_accepted_at=timezone.now() if policy_accepted else None,
            patient=patient or _match_patient(profile.organization, email=email.strip(), phone=phone, cpf=cpf),
        )
        if verification is not None:
            consume_code(verification)
        # Sem vaga no plano, o pedido de paciente novo espera a clínica decidir.
        no_room = booking.patient_id is None and not _has_room_for_patient(profile.organization)
        # A página segue no ar, mas sem Agenda no plano nenhuma sessão nasce sozinha.
        has_agenda = not plan_lacks_feature(profile.organization, "agenda")
        automatic = confirms_alone(profile) and has_agenda and not no_room
        if automatic:
            booking = confirm_request(booking=booking, actor=None)
    if not automatic:
        _notify_team(booking, confirmed=False, no_room=no_room)
    return booking


# --- Decisão da equipe ------------------------------------------------------------


def requests_visible_to(*, organization, membership, user):
    queryset = OnlineBookingRequest.objects.filter(organization=organization).select_related(
        "therapist", "patient", "appointment"
    )
    if is_limited(membership, "scheduling"):
        queryset = queryset.filter(therapist=user)
    return queryset


def _has_room_for_patient(organization) -> bool:
    try:
        enforce_patient_limit(organization)
    except PlanRestriction:
        return False
    return True


def _ensure_patient(booking: OnlineBookingRequest) -> Patient:
    if booking.patient_id:
        return booking.patient
    from apps.scheduling.services.booking_public import session_price

    enforce_patient_limit(booking.organization)
    price = session_price(booking.profile) if booking.profile else None
    patient = Patient.objects.create(
        organization=booking.organization,
        therapist=booking.therapist,
        full_name=booking.full_name,
        email=booking.email,
        phone=booking.phone,
        cpf=booking.cpf if booking.cpf and not cpf_in_use(booking.cpf, organization=booking.organization) else None,
        referral_source="Agendamento online",
        # O valor de referência do profissional, para a sessão não nascer com R$ 0.
        **({"session_value": price} if price is not None else {}),
    )
    booking.patient = patient
    from apps.communications.services.preferences import get_or_create_preference

    # Ficha nova: o WhatsApp só fica liberado se a pessoa marcou na página.
    preference = get_or_create_preference(booking.therapist, patient, organization=booking.organization)
    if preference.allow_whatsapp != booking.whatsapp_reminders:
        preference.allow_whatsapp = booking.whatsapp_reminders
        preference.save(update_fields=["allow_whatsapp", "updated_at"])
    return patient


@transaction.atomic
def confirm_request(*, booking: OnlineBookingRequest, actor) -> OnlineBookingRequest:
    from apps.scheduling.services.appointments import create_appointment
    from apps.users.models import User

    booking = (
        OnlineBookingRequest.objects.select_for_update(of=("self",))
        .select_related("profile", "therapist")
        .get(pk=booking.pk)
    )
    if booking.status != OnlineBookingRequest.Status.PENDING:
        raise ValidationError("Este pedido já foi respondido.")
    if booking.start_time <= timezone.now():
        raise ValidationError("O horário deste pedido já passou. Recuse e combine outro com o paciente.")
    # O cadeado do terapeuta vem antes do cadeado do plano, como em ``create_request``.
    User.objects.select_for_update().get(pk=booking.therapist_id)
    is_new = booking.patient_id is None
    patient = _ensure_patient(booking)
    value = patient.session_value if patient.session_value is not None else 0
    appointment = create_appointment(
        actor=actor or booking.therapist,
        validated_data={
            "organization": booking.organization,
            "therapist": booking.therapist,
            "patient": patient,
            "start_time": booking.start_time,
            "end_time": booking.end_time,
            "duration_minutes": int((booking.end_time - booking.start_time).total_seconds() // 60),
            "modality": booking.modality,
            "appointment_type": (
                Appointment.AppointmentType.ASSESSMENT if is_new else Appointment.AppointmentType.PSYCHOTHERAPY
            ),
            "session_value": value,
            "origin": Appointment.Origin.ONLINE_BOOKING,
            "notes": (f"Agendado online. Recado: {booking.message}" if booking.message else "Agendado online."),
        },
    )
    booking.status = OnlineBookingRequest.Status.CONFIRMED
    booking.appointment = appointment
    booking.decided_by = actor
    booking.decided_at = timezone.now()
    booking.save(update_fields=["status", "appointment", "patient", "decided_by", "decided_at", "updated_at"])
    transaction.on_commit(lambda: _email_patient(booking, confirmed=True))
    if actor is None:
        transaction.on_commit(lambda: _notify_team(booking, confirmed=True))
    return booking


@transaction.atomic
def decline_request(*, booking: OnlineBookingRequest, actor, reason: str = "") -> OnlineBookingRequest:
    booking = OnlineBookingRequest.objects.select_for_update().get(pk=booking.pk)
    if booking.status != OnlineBookingRequest.Status.PENDING:
        raise ValidationError("Este pedido já foi respondido.")
    booking.status = OnlineBookingRequest.Status.DECLINED
    booking.decline_reason = (reason or "").strip()[:300]
    booking.decided_by = actor
    booking.decided_at = timezone.now()
    booking.save(update_fields=["status", "decline_reason", "decided_by", "decided_at", "updated_at"])
    transaction.on_commit(lambda: _email_patient(booking, confirmed=False))
    return booking


# --- Avisos ---------------------------------------------------------------------


def _notify_team(booking: OnlineBookingRequest, *, confirmed: bool, no_room: bool = False) -> None:
    from apps.communications.services.system_notifications import notify_online_booking

    notify_online_booking(booking=booking, confirmed=confirmed, no_room=no_room)


def _change_line(booking: OnlineBookingRequest, patient, clinic: str) -> str:
    """Link pessoal para confirmar, cancelar ou pedir outro horário, sem ligar para a clínica."""

    from apps.communications.models import PublicCommunicationActionToken
    from apps.communications.services.public_actions import _appointment_link_ttl_hours

    appointment = booking.appointment
    if appointment is None:
        return f"Se precisar remarcar, fale com {clinic}."
    _, raw = PublicCommunicationActionToken.issue(
        owner=booking.therapist,
        patient=patient,
        appointment=appointment,
        purpose=PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT,
        ttl_hours=_appointment_link_ttl_hours(appointment),
    )
    link = f"{settings.FRONTEND_URL.rstrip('/')}/comunicacoes/acao/{raw}"
    return f"Para confirmar presença, cancelar ou pedir outro horário, use este link pessoal:\n{link}"


def _greeting(full_name: str) -> str:
    """O nome vem de uma página aberta: só entra no e-mail se parecer nome (nada de link ou marcação)."""

    words = full_name.split()
    first_name = words[0] if words else ""
    is_name = len(first_name) <= 30 and re.sub(r"['’-]", "", first_name).isalpha()
    return f"Olá, {first_name}." if is_name else "Olá."


def _email_patient(booking: OnlineBookingRequest, *, confirmed: bool) -> None:
    """E-mail ao paciente. Sem canal de e-mail ativo, a equipe combina por telefone."""

    from apps.communications.models import Communication
    from apps.communications.services.creation import create_communication

    patient = booking.patient
    # Com ficha, vai para o e-mail do cadastro, nunca para o digitado: quem preenche a página
    # pode não ser o paciente. Sem ficha (recusa de pessoa nova), só há o e-mail do pedido.
    if patient is not None and not (patient.email or "").strip():
        return
    tz = profile_timezone(booking.profile) if booking.profile else ZoneInfo(settings.TIME_ZONE)
    when = booking.start_time.astimezone(tz)
    greeting = _greeting(booking.full_name)
    clinic = booking.organization.name or "a clínica"
    if confirmed:
        subject = "Sessão confirmada"
        mode = "online" if booking.modality == Appointment.Modality.ONLINE else "presencial"
        body = (
            f"{greeting}\n\nSua sessão ({mode}) com {booking.therapist.full_name} está confirmada "
            f"para {when:%d/%m/%Y} às {when:%H:%M}.\n\n"
            f"{_change_line(booking, patient, clinic)}"
        )
    else:
        subject = "Pedido de horário não confirmado"
        reason = f"\n\nRecado da clínica: {booking.decline_reason}" if booking.decline_reason else ""
        body = (
            f"{greeting}\n\nNão foi possível confirmar o horário de {when:%d/%m/%Y} às {when:%H:%M}."
            f"{reason}\n\nVocê pode escolher outro horário na página de agendamento ou falar com {clinic}."
        )
    try:
        with transaction.atomic():
            create_communication(
                owner=booking.therapist,
                created_by=booking.decided_by,
                channel=Communication.Channel.EMAIL,
                category=Communication.Category.PATIENT_MESSAGE,
                organization=booking.organization,
                patient=patient,
                booking_request=booking if patient is None else None,
                subject=subject,
                body=body,
                idempotency_key=f"online-booking:{booking.pk}:{booking.status}",
                source_event=f"agenda.online_booking_{booking.status}",
                source_object_type=OnlineBookingRequest._meta.label,
                source_object_id=str(booking.pk),
            )
    except Exception as exc:  # canal desligado, limite do plano etc.
        logger.info("online_booking_email_skipped", extra={"reason": exc.__class__.__name__})
