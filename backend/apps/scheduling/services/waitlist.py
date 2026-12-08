"""Lista de espera: casar pedidos com horários livres e oferecer a vaga ao paciente.

Fluxo: a equipe põe o paciente na lista com as preferências; quando um horário
vaga, ``matching_entries`` mostra quem combina; ``offer_slot`` gera um link
para o paciente; quem aceitar primeiro (``accept_offer``) fica com a sessão.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import front_desk_q, is_limited
from apps.scheduling.integrations import create_appointment_transaction
from apps.scheduling.models import Appointment, WaitlistEntry, WaitlistOffer
from apps.scheduling.selectors.conflicts import get_appointment_conflicts

logger = logging.getLogger(__name__)

OFFER_MAX_HOURS = 48
PERIOD_HOURS = {
    WaitlistEntry.Period.MORNING: (0, 12),
    WaitlistEntry.Period.AFTERNOON: (12, 18),
    WaitlistEntry.Period.EVENING: (18, 24),
}


def entries_visible_to(*, organization, membership, user):
    """Terapeuta vê só os pedidos dele ou dos pacientes dele; a recepção vê todos."""

    queryset = WaitlistEntry.objects.filter(organization=organization).select_related("patient", "therapist")
    if is_limited(membership, "scheduling"):
        from django.db.models import Q

        queryset = queryset.filter(Q(therapist=user) | Q(therapist__isnull=True, patient__therapist=user))
    return queryset


def entry_fits(entry: WaitlistEntry, *, start: datetime, therapist_id: int, modality: str) -> bool:
    local = timezone.localtime(start)
    if entry.therapist_id and entry.therapist_id != therapist_id:
        return False
    if entry.weekdays and local.weekday() not in entry.weekdays:
        return False
    hours = PERIOD_HOURS.get(entry.period)
    if hours and not (hours[0] <= local.hour < hours[1]):
        return False
    if entry.modality and modality and entry.modality != modality:
        return False
    return True


def matching_entries(*, organization, membership, user, start, end, therapist, modality: str = ""):
    """Quem está esperando e combina com o horário, na ordem de chegada."""

    waiting = entries_visible_to(organization=organization, membership=membership, user=user).filter(
        status=WaitlistEntry.Status.WAITING
    )
    matches = []
    for entry in waiting:
        if not entry_fits(entry, start=start, therapist_id=therapist.pk, modality=modality):
            continue
        busy = get_appointment_conflicts(
            organization=organization,
            therapist=therapist,
            patient=entry.patient,
            start_time=start,
            end_time=end,
        )
        if busy.patient:
            continue
        matches.append(entry)
    return matches


def _offer_ttl_hours(start) -> int:
    hours = math.floor((start - timezone.now()).total_seconds() / 3600)
    return max(1, min(OFFER_MAX_HOURS, hours))


@transaction.atomic
def offer_slot(*, actor, organization, entry: WaitlistEntry, start, end, therapist, modality: str, session_value):
    """Cria a oferta e o link do paciente. Envia por e-mail quando o canal estiver ativo."""

    from apps.communications.models import PublicCommunicationActionToken

    entry = WaitlistEntry.objects.select_for_update().get(pk=entry.pk, organization=organization)
    if entry.status != WaitlistEntry.Status.WAITING:
        raise ValidationError("Esta pessoa não está mais aguardando vaga.")
    if start <= timezone.now():
        raise ValidationError("Escolha um horário futuro.")
    if end <= start:
        raise ValidationError("O fim precisa ser depois do início.")
    if not OrganizationMembership.objects.filter(
        organization=organization, user=therapist, status=OrganizationMembership.Status.ACTIVE
    ).exists():
        raise ValidationError("O profissional não pertence à organização.")
    conflicts = get_appointment_conflicts(
        organization=organization, therapist=therapist, patient=entry.patient, start_time=start, end_time=end
    )
    if conflicts.therapist or conflicts.schedule_block:
        raise ValidationError("Este horário já está ocupado na agenda do profissional.")
    if conflicts.patient:
        raise ValidationError("O paciente já tem uma sessão neste horário.")

    offer = WaitlistOffer.objects.create(
        organization=organization,
        entry=entry,
        therapist=therapist,
        start_time=start,
        end_time=end,
        modality=modality or Appointment.Modality.IN_PERSON,
        session_value=session_value,
        created_by=actor,
    )
    _, raw = PublicCommunicationActionToken.issue(
        owner=therapist,
        patient=entry.patient,
        purpose=PublicCommunicationActionToken.Purpose.WAITLIST_OFFER,
        ttl_hours=_offer_ttl_hours(start),
        metadata={"offer_id": offer.pk},
    )
    link = f"{settings.FRONTEND_URL.rstrip('/')}/comunicacoes/acao/{raw}"
    sent = _send_offer_email(actor=actor, offer=offer, link=link)
    return offer, link, sent


def _send_offer_email(*, actor, offer: WaitlistOffer, link: str) -> bool:
    """Tenta enviar por e-mail; sem canal ativo, a equipe manda o link por WhatsApp."""

    from apps.communications.models import Communication
    from apps.communications.services.creation import create_communication

    patient = offer.entry.patient
    if not (patient.email or "").strip():
        return False
    local = timezone.localtime(offer.start_time)
    first_name = (patient.display_name or patient.full_name or "").split(" ")[0]
    therapist_name = (offer.therapist.full_name or "").strip()
    body = (
        f"Olá, {first_name}.\n\n"
        f"Abriu um horário {local:%d/%m} às {local:%H:%M}"
        + (f" com {therapist_name}" if therapist_name else "")
        + ". Você estava na lista de espera, então guardamos a vaga para você ver primeiro.\n\n"
        f"Para ficar com o horário ou recusar, abra o link:\n{link}\n\n"
        "A vaga é de quem confirmar primeiro."
    )
    try:
        with transaction.atomic():
            create_communication(
                owner=offer.therapist,
                created_by=actor,
                channel=Communication.Channel.EMAIL,
                category=Communication.Category.PATIENT_MESSAGE,
                organization=offer.organization,
                patient=patient,
                subject="Abriu um horário para você",
                body=body,
                idempotency_key=f"waitlist-offer:{offer.pk}",
                source_event="waitlist.offer",
                source_object_type="agenda.WaitlistOffer",
                source_object_id=str(offer.pk),
            )
        return True
    except Exception as exc:  # canal desligado, limite do plano etc.: segue com o link
        logger.info("waitlist_offer_email_skipped", extra={"reason": exc.__class__.__name__})
        return False


def offer_for_token(token) -> WaitlistOffer | None:
    offer_id = (token.metadata or {}).get("offer_id")
    if not offer_id:
        return None
    return (
        WaitlistOffer.objects.select_related("entry__patient", "therapist", "organization").filter(pk=offer_id).first()
    )


def offer_payload(offer: WaitlistOffer) -> dict[str, object]:
    patient_name = (offer.entry.patient.display_name or "").strip()
    open_ = offer.status == WaitlistOffer.Status.PENDING and offer.start_time > timezone.now()
    return {
        "start_time": timezone.localtime(offer.start_time).isoformat(),
        "end_time": timezone.localtime(offer.end_time).isoformat(),
        "modality": offer.modality,
        "modality_display": offer.get_modality_display(),
        "therapist_name": (offer.therapist.full_name or "").strip(),
        "patient_first_name": patient_name.split()[0] if patient_name else "",
        "status": offer.status if open_ or offer.status != WaitlistOffer.Status.PENDING else "expired",
        "can_respond": open_,
    }


@transaction.atomic
def accept_offer(offer: WaitlistOffer) -> WaitlistOffer:
    from apps.scheduling.services.appointments import create_appointment

    offer = WaitlistOffer.objects.select_for_update().select_related("entry__patient", "therapist").get(pk=offer.pk)
    entry = WaitlistEntry.objects.select_for_update().get(pk=offer.entry_id)
    if offer.status != WaitlistOffer.Status.PENDING or offer.start_time <= timezone.now():
        raise ValidationError("Esta vaga não está mais disponível.")
    conflicts = get_appointment_conflicts(
        organization=offer.organization,
        therapist=offer.therapist,
        patient=entry.patient,
        start_time=offer.start_time,
        end_time=offer.end_time,
    )
    if conflicts.therapist or conflicts.schedule_block or entry.status != WaitlistEntry.Status.WAITING:
        # Não lança erro: a marcação precisa ficar gravada. Quem chama olha o status.
        offer.status = WaitlistOffer.Status.TAKEN
        offer.responded_at = timezone.now()
        offer.save(update_fields=["status", "responded_at"])
        return offer

    appointment = create_appointment(
        actor=offer.created_by,
        validated_data={
            "organization": offer.organization,
            "patient": entry.patient,
            "therapist": offer.therapist,
            "start_time": offer.start_time,
            "end_time": offer.end_time,
            "duration_minutes": int((offer.end_time - offer.start_time).total_seconds() // 60),
            "modality": offer.modality,
            "session_value": offer.session_value,
            "notes": "Encaixe pela lista de espera.",
        },
    )
    now = timezone.now()
    appointment.status = Appointment.Status.CONFIRMED
    appointment.patient_response = Appointment.PatientResponse.CONFIRMED
    appointment.patient_response_at = now
    appointment.save(update_fields=["status", "patient_response", "patient_response_at", "updated_at"])
    # Confirmar gera a cobrança, como quando a equipe confirma. Sessão sem valor não é cobrada.
    if appointment.session_value and appointment.session_value > 0:
        create_appointment_transaction(appointment=appointment)

    offer.status = WaitlistOffer.Status.ACCEPTED
    offer.responded_at = now
    offer.appointment = appointment
    offer.save(update_fields=["status", "responded_at", "appointment"])
    entry.status = WaitlistEntry.Status.SCHEDULED
    entry.appointment = appointment
    entry.save(update_fields=["status", "appointment", "updated_at"])
    # Quem recebeu a mesma vaga fica sabendo que ela foi preenchida.
    WaitlistOffer.objects.filter(
        therapist=offer.therapist,
        status=WaitlistOffer.Status.PENDING,
        start_time__lt=offer.end_time,
        end_time__gt=offer.start_time,
    ).exclude(pk=offer.pk).update(status=WaitlistOffer.Status.TAKEN, responded_at=now)
    transaction.on_commit(lambda: _notify_team(offer=offer, accepted=True))
    return offer


@transaction.atomic
def decline_offer(offer: WaitlistOffer) -> WaitlistOffer:
    offer = WaitlistOffer.objects.select_for_update().get(pk=offer.pk)
    if offer.status != WaitlistOffer.Status.PENDING:
        raise ValidationError("Esta vaga não está mais disponível.")
    offer.status = WaitlistOffer.Status.DECLINED
    offer.responded_at = timezone.now()
    offer.save(update_fields=["status", "responded_at"])
    transaction.on_commit(lambda: _notify_team(offer=offer, accepted=False))
    return offer


def _notify_team(*, offer: WaitlistOffer, accepted: bool) -> None:
    """Avisa o terapeuta e quem cuida da agenda, sem o nome do paciente."""

    from apps.communications.services.notifications import create_notification
    from apps.communications.services.system_notifications import appointment_agenda_url

    local = timezone.localtime(offer.start_time)
    recipients = {offer.therapist_id: offer.therapist}
    desk = OrganizationMembership.objects.select_related("user").filter(
        front_desk_q(),
        organization=offer.organization,
        status=OrganizationMembership.Status.ACTIVE,
    )
    for membership in desk:
        recipients.setdefault(membership.user_id, membership.user)
    title = "Vaga da lista de espera preenchida" if accepted else "Paciente recusou a vaga oferecida"
    event_type = "waitlist.offer_accepted" if accepted else "waitlist.offer_declined"
    target = offer.appointment if accepted and offer.appointment_id else None
    for recipient in recipients.values():
        try:
            create_notification(
                organization=offer.organization,
                owner=offer.therapist,
                recipient=recipient,
                title=title,
                message=(
                    f"Horário de {local:%d/%m} às {local:%H:%M}"
                    + (
                        ": a sessão já está na agenda, confirmada."
                        if accepted
                        else ". Ofereça a outra pessoa da lista."
                    )
                ),
                event_type=event_type,
                category="agenda",
                priority="normal" if accepted else "high",
                internal_url=appointment_agenda_url(target) if target else "/dashboard/agenda/lista-de-espera",
                action_label="Abrir agenda" if accepted else "Ver lista de espera",
                metadata={"source": "waitlist"},
                deduplication_key=f"{event_type}:{offer.pk}:{recipient.pk}",
            )
        except Exception:
            logger.warning("waitlist_notification_failed", exc_info=True)


AUTO_OFFER_MIN_LEAD = timedelta(hours=2)
AUTO_OFFER_MAX_PEOPLE = 10


def auto_offer_cancelled_slot(appointment: Appointment) -> int:
    """Sessão cancelada: oferece o horário a todos da lista que combinam, de uma vez.

    Só vale com a opção ligada na clínica e com pelo menos duas horas de
    antecedência. Recebe quem tem e-mail e ainda não tem outra oferta aberta;
    quem combina mas não tem e-mail fica para a equipe oferecer à mão.
    Quem aceitar primeiro leva (``accept_offer``).
    """

    from apps.organizations.models import OrganizationSettings

    organization = appointment.organization
    enabled = OrganizationSettings.objects.filter(organization=organization, auto_offer_waitlist=True).exists()
    if not enabled or appointment.start_time <= timezone.now() + AUTO_OFFER_MIN_LEAD:
        return 0
    therapist = appointment.therapist
    with_open_offer = WaitlistOffer.objects.filter(
        organization=organization, status=WaitlistOffer.Status.PENDING, start_time__gt=timezone.now()
    ).values("entry_id")
    waiting = (
        WaitlistEntry.objects.filter(organization=organization, status=WaitlistEntry.Status.WAITING)
        .exclude(patient_id=appointment.patient_id)
        .exclude(pk__in=with_open_offer)
        .select_related("patient")
        .order_by("created_at", "pk")
    )
    offered = 0
    without_email = 0
    for entry in waiting:
        if not entry_fits(
            entry, start=appointment.start_time, therapist_id=therapist.pk, modality=appointment.modality
        ):
            continue
        if not (entry.patient.email or "").strip():
            without_email += 1
            continue
        if offered >= AUTO_OFFER_MAX_PEOPLE:
            continue
        try:
            offer_slot(
                actor=None,
                organization=organization,
                entry=entry,
                start=appointment.start_time,
                end=appointment.end_time,
                therapist=therapist,
                modality=appointment.modality,
                session_value=appointment.session_value or 0,
            )
        except ValidationError:
            # Paciente ocupado no horário, profissional já com outra sessão etc.
            continue
        offered += 1
    if offered or without_email:
        _notify_team_auto_offer(appointment=appointment, offered=offered, without_email=without_email)
    return offered


def _notify_team_auto_offer(*, appointment: Appointment, offered: int, without_email: int) -> None:
    """Conta para a equipe o que saiu sozinho, sem nome de paciente."""

    from apps.communications.services.notifications import create_notification

    local = timezone.localtime(appointment.start_time)
    parts = []
    if offered:
        parts.append(f"oferecido a {offered} {'pessoa' if offered == 1 else 'pessoas'} da lista de espera por e-mail")
    if without_email:
        parts.append(
            f"{without_email} {'pessoa combina' if without_email == 1 else 'pessoas combinam'} mas está sem e-mail"
            " e precisa de oferta à mão"
        )
    message = f"Horário cancelado de {local:%d/%m} às {local:%H:%M}: " + "; ".join(parts) + "."
    recipients = {appointment.therapist_id: appointment.therapist}
    desk = OrganizationMembership.objects.select_related("user").filter(
        front_desk_q(),
        organization=appointment.organization,
        status=OrganizationMembership.Status.ACTIVE,
    )
    for membership in desk:
        recipients.setdefault(membership.user_id, membership.user)
    for recipient in recipients.values():
        try:
            create_notification(
                organization=appointment.organization,
                owner=appointment.therapist,
                recipient=recipient,
                title="Vaga oferecida à lista de espera" if offered else "Vaga combina com a lista de espera",
                message=message,
                event_type="waitlist.auto_offered",
                category="agenda",
                priority="normal" if offered else "high",
                internal_url="/dashboard/agenda/lista-de-espera",
                action_label="Ver lista de espera",
                metadata={"source": "waitlist"},
                deduplication_key=f"waitlist.auto_offered:{appointment.pk}:{recipient.pk}",
            )
        except Exception:
            logger.warning("waitlist_notification_failed", exc_info=True)
