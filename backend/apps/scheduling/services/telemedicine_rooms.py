from __future__ import annotations

import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.billing.models import Subscription
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import has_capability, is_management
from apps.scheduling.exceptions import (
    TelemedicineAccessDeniedError,
    TelemedicineDisabledError,
    TelemedicineEncryptionUnavailableError,
    TelemedicineInvalidStateError,
    TelemedicineOutsideJoinWindowError,
    TelemedicineProviderUnavailableError,
)
from apps.scheduling.integrations.telemedicine import (
    TelemedicineProviderError,
    get_telemedicine_provider,
)
from apps.scheduling.models import Appointment, TelemedicineRoom
from apps.scheduling.telemedicine_config import get_telemedicine_config

NO_SHOW_ELIGIBLE = (
    TelemedicineRoom.Status.PENDING,
    TelemedicineRoom.Status.AVAILABLE,
    TelemedicineRoom.Status.WAITING,
)


def _organization_allows_telemedicine(room: TelemedicineRoom) -> bool:
    organization_settings = getattr(room.organization, "settings", None)
    return bool(organization_settings and organization_settings.allow_telemedicine)


def _plan_allows_telemedicine(room: TelemedicineRoom) -> bool:
    subscription = (
        Subscription.objects.select_related("plan")
        .filter(
            user=room.appointment.therapist,
            status__in=[
                Subscription.Status.TRIALING,
                Subscription.Status.ACTIVE,
                Subscription.Status.PAST_DUE,
            ],
        )
        .order_by("-created_at")
        .first()
    )
    return bool(
        subscription
        and subscription.has_access
        and subscription.plan.has_telemedicine
    )


# Mensagens públicas: sem nomes de variáveis ou serviços (o frontend descarta
# texto técnico). O passo a passo para administradores está em
# docs/12-operacao/telemedicina.md.
AVAILABILITY_MESSAGES = {
    "server_disabled": (
        "O atendimento online está desligado neste servidor. Quem administra o "
        "sistema precisa ativá-lo e configurar o servidor de vídeo."
    ),
    "provider_not_configured": "O servidor de vídeo do atendimento online ainda não foi configurado.",
    "organization_disabled": (
        "O atendimento online está desativado para este consultório. "
        "Ative em Configurações, na aba Atendimento."
    ),
    "plan": "O plano atual não inclui atendimento online.",
}


def _subscription_allows_telemedicine(user) -> bool:
    return Subscription.objects.filter(
        user=user,
        status__in=[
            Subscription.Status.TRIALING,
            Subscription.Status.ACTIVE,
            Subscription.Status.PAST_DUE,
        ],
        plan__has_telemedicine=True,
    ).exists()


def telemedicine_availability(*, organization, user) -> dict:
    """Diz se o consultório pode usar o atendimento online e, se não, por quê.

    Segue a mesma ordem de checagem das ações da sala, para a tela explicar o
    motivo antes de o profissional clicar.
    """

    config = get_telemedicine_config()
    organization_settings = getattr(organization, "settings", None)
    if not config.enabled:
        reason = "server_disabled"
    elif not config.provider_configured:
        reason = "provider_not_configured"
    elif not (organization_settings and organization_settings.allow_telemedicine):
        reason = "organization_disabled"
    elif not _subscription_allows_telemedicine(user):
        reason = "plan"
    else:
        return {"available": True, "reason": None, "message": ""}
    return {"available": False, "reason": reason, "message": AVAILABILITY_MESSAGES[reason]}


def join_window(room: TelemedicineRoom, *, participant: str = "professional"):
    """Quando a pessoa pode entrar na sala.

    Abre ``join_before_minutes`` antes do horário. O paciente só entra pela
    primeira vez até ``late_entry_minutes`` depois do horário marcado; quem já
    entrou (e caiu, por exemplo) e o profissional podem voltar até
    ``join_after_minutes`` depois do fim da consulta.
    """

    config = get_telemedicine_config()
    appointment = room.appointment
    opens_at = appointment.start_time - timedelta(minutes=config.join_before_minutes)
    reconnect_until = appointment.end_time + timedelta(minutes=config.join_after_minutes)
    if participant == "patient" and not room.patient_joined_at:
        closes_at = appointment.start_time + timedelta(minutes=config.late_entry_minutes)
    else:
        closes_at = reconnect_until
    return opens_at, closes_at


def entry_deadline(room: TelemedicineRoom):
    config = get_telemedicine_config()
    return room.appointment.start_time + timedelta(minutes=config.late_entry_minutes)


def mark_room_no_show_if_due(room: TelemedicineRoom, *, now=None) -> bool:
    """Passou o prazo de entrada e o paciente não entrou: encerra a sala como
    "Paciente não compareceu" e revoga os convites. A consulta na agenda não é
    marcada como falta aqui: isso é decisão do profissional (pode gerar cobrança).

    Não vale para a sala com falha do provedor não resolvida (``failure_code``):
    o paciente pode ter tentado entrar. Ela termina como "Expirada"."""

    now = now or timezone.now()
    if (
        room.patient_joined_at
        or room.failure_code
        or room.status not in NO_SHOW_ELIGIBLE
        or now <= entry_deadline(room)
    ):
        return False
    with transaction.atomic():
        locked = TelemedicineRoom.objects.select_for_update().get(pk=room.pk)
        if locked.patient_joined_at or locked.failure_code or locked.status not in NO_SHOW_ELIGIBLE:
            return False
        locked.transition_to(TelemedicineRoom.Status.NO_SHOW, save=False)
        locked.revoked_at = locked.revoked_at or now
        locked.ended_at = locked.ended_at or now
        locked.save()
        locked.invitations.filter(revoked_at__isnull=True).update(revoked_at=now, updated_at=now)
    room.refresh_from_db()
    if locked.provider_room_sid or locked.professional_joined_at:
        from apps.scheduling.services.telemedicine_lifecycle import _close_provider_room_safely

        transaction.on_commit(lambda: _close_provider_room_safely(locked.provider_room_name))
    return True


def mark_telemedicine_no_shows(*, organization=None, batch_size: int = 200) -> int:
    config = get_telemedicine_config()
    cutoff = timezone.now() - timedelta(minutes=config.late_entry_minutes)
    queryset = TelemedicineRoom.objects.select_related("appointment").filter(
        status__in=NO_SHOW_ELIGIBLE,
        patient_joined_at__isnull=True,
        failure_code="",
        appointment__start_time__lt=cutoff,
    )
    if organization is not None:
        queryset = queryset.filter(organization=organization)
    return sum(1 for room in queryset.order_by("appointment__start_time")[:batch_size] if mark_room_no_show_if_due(room))


def finish_abandoned_room_if_due(room: TelemedicineRoom, *, now=None) -> bool:
    """Encerra a consulta cuja sala esvaziou, depois que ninguém mais pode voltar.

    Vale só para a sala já fechada no provedor (sem ``provider_room_sid``) e em
    que o paciente entrou; sem paciente, vale a regra de não comparecimento.
    """

    now = now or timezone.now()
    with transaction.atomic():
        locked = TelemedicineRoom.objects.select_for_update().get(pk=room.pk)
        if (
            locked.status != TelemedicineRoom.Status.WAITING
            or locked.provider_room_sid
            or not locked.patient_joined_at
            or now <= join_window(locked)[1]
        ):
            return False
        # O atendimento acabou quando a última pessoa saiu, não quando a janela fechou.
        locked.ended_at = locked.ended_at or locked.last_participant_left_at
        locked.transition_to(TelemedicineRoom.Status.FINISHED, save=False)
        locked.revoked_at = locked.revoked_at or now
        locked.save()
        locked.invitations.filter(revoked_at__isnull=True).update(revoked_at=now, updated_at=now)
    return True


def finish_abandoned_telemedicine_rooms(*, batch_size: int = 100) -> int:
    now = timezone.now()
    cutoff = now - timedelta(minutes=get_telemedicine_config().join_after_minutes)
    rooms = TelemedicineRoom.objects.filter(
        status=TelemedicineRoom.Status.WAITING,
        provider_room_sid="",
        patient_joined_at__isnull=False,
        appointment__end_time__lt=cutoff,
    ).order_by("appointment__end_time")[:batch_size]
    return sum(1 for room in rooms if finish_abandoned_room_if_due(room, now=now))


def validate_room_availability(
    *,
    room: TelemedicineRoom,
    require_join_window: bool,
    participant: str = "professional",
) -> None:
    config = get_telemedicine_config()
    if not config.enabled:
        raise TelemedicineDisabledError(AVAILABILITY_MESSAGES["server_disabled"])
    if not _organization_allows_telemedicine(room):
        raise TelemedicineDisabledError(AVAILABILITY_MESSAGES["organization_disabled"])
    if not config.provider_configured:
        raise TelemedicineProviderUnavailableError(AVAILABILITY_MESSAGES["provider_not_configured"])
    if not _plan_allows_telemedicine(room):
        raise TelemedicineAccessDeniedError(AVAILABILITY_MESSAGES["plan"])

    appointment = room.appointment
    if appointment.modality not in {
        Appointment.Modality.ONLINE,
        Appointment.Modality.HYBRID,
    }:
        raise TelemedicineInvalidStateError(
            "Esta consulta não está configurada para atendimento online."
        )
    if appointment.status in {
        Appointment.Status.CANCELLED,
        Appointment.Status.COMPLETED,
        Appointment.Status.MISSED,
    }:
        raise TelemedicineInvalidStateError(
            "O atendimento não pode ser iniciado neste estado."
        )
    if mark_room_no_show_if_due(room):
        raise TelemedicineInvalidStateError(
            "O prazo para entrar terminou e o paciente não compareceu. A sala foi encerrada."
        )
    if not room.is_accessible:
        raise TelemedicineInvalidStateError(
            "A sala expirou, foi revogada ou já foi encerrada."
        )

    if require_join_window:
        now = timezone.now()
        opens_at, closes_at = join_window(room, participant=participant)
        if now < opens_at:
            local = timezone.localtime(opens_at)
            raise TelemedicineOutsideJoinWindowError(
                f"A sala abre em {local:%d/%m} às {local:%H:%M}, "
                f"{config.join_before_minutes} minutos antes do horário."
            )
        if now > closes_at:
            raise TelemedicineOutsideJoinWindowError(
                f"O prazo para entrar terminou ({config.late_entry_minutes} minutos depois do horário)."
                if participant == "patient" and not room.patient_joined_at
                else "A janela de acesso desta sala terminou."
            )


def validate_professional_access(*, actor, room: TelemedicineRoom) -> None:
    membership = (
        OrganizationMembership.objects.filter(
            organization=room.organization,
            user=actor,
            status=OrganizationMembership.Status.ACTIVE,
        )
        .select_related("organization", "user")
        .first()
    )
    allowed_role = is_management(membership)
    responsible_therapist = actor.pk == room.appointment.therapist_id
    if not (
        membership
        and has_capability(membership, "scheduling.view")
        and (allowed_role or responsible_therapist)
    ):
        raise TelemedicineAccessDeniedError(
            "Você não possui acesso a este atendimento."
        )


def ensure_e2ee_key(*, room: TelemedicineRoom) -> TelemedicineRoom:
    config = get_telemedicine_config()
    locked = TelemedicineRoom.objects.select_for_update().get(pk=room.pk)
    if not locked.e2ee_key:
        locked.e2ee_key = secrets.token_urlsafe(32)
        locked.e2ee_enabled = True
        locked.save(update_fields=["e2ee_key", "e2ee_enabled", "updated_at"])
    if config.require_e2ee and not locked.e2ee_key:
        raise TelemedicineEncryptionUnavailableError(
            "Não foi possível iniciar a chamada com segurança."
        )
    return locked


def clear_provider_failure(room: TelemedicineRoom) -> None:
    """Esquece a falha do provedor, sem salvar, quando a sala volta a funcionar.

    Se a sala só voltou depois do prazo de entrada, o paciente ficou de fora por
    causa da falha: o registro permanece para não virar "Paciente não compareceu".
    """

    if room.patient_joined_at or timezone.now() <= entry_deadline(room):
        room.failure_code = ""


def ensure_provider_room(*, room: TelemedicineRoom) -> TelemedicineRoom:
    """Cria a sala no provedor, se ainda não existir.

    Uma falha do provedor só é registrada em ``failure_code``: a sala continua
    acessível e a próxima entrada tenta de novo.
    """

    validate_room_availability(room=room, require_join_window=False)
    if room.provider_room_sid:
        return room

    config = get_telemedicine_config()
    provider = get_telemedicine_provider()
    try:
        provider_room = provider.create_room(
            room_name=room.provider_room_name,
            max_participants=config.max_participants,
            empty_timeout_seconds=config.empty_room_timeout_seconds,
        )
    except TelemedicineProviderError as exc:
        # A sala pode ter sido encerrada, reaberta ou criada por outra entrada
        # enquanto o provedor não respondia; nesses casos a falha não é dela.
        TelemedicineRoom.objects.filter(
            pk=room.pk,
            provider_room_name=room.provider_room_name,
            provider_room_sid="",
            revoked_at__isnull=True,
        ).exclude(status__in=TelemedicineRoom.TERMINAL_STATUSES).update(
            failure_code="provider_room_create_failed",
            updated_at=timezone.now(),
        )
        raise TelemedicineProviderUnavailableError(
            "O atendimento online está temporariamente indisponível."
        ) from exc

    with transaction.atomic():
        locked = TelemedicineRoom.objects.select_for_update().get(pk=room.pk)
        still_open = locked.is_accessible and locked.provider_room_name == room.provider_room_name
        if still_open:
            locked.provider_room_sid = provider_room.sid
            clear_provider_failure(locked)
            if locked.status == TelemedicineRoom.Status.PENDING:
                locked.transition_to(TelemedicineRoom.Status.AVAILABLE, save=False)
            locked.save()
    if not still_open:
        from apps.scheduling.services.telemedicine_lifecycle import _close_provider_room_safely

        _close_provider_room_safely(room.provider_room_name)
        raise TelemedicineInvalidStateError(
            "A sala expirou, foi revogada ou já foi encerrada."
        )
    return locked


def open_telemedicine_room(*, actor, room: TelemedicineRoom) -> TelemedicineRoom:
    validate_professional_access(actor=actor, room=room)
    validate_room_availability(room=room, require_join_window=True)
    room = ensure_provider_room(room=room)
    with transaction.atomic():
        locked = ensure_e2ee_key(room=room)
        if locked.status == TelemedicineRoom.Status.AVAILABLE:
            locked.transition_to(TelemedicineRoom.Status.WAITING)
        return locked


def finish_telemedicine_room(*, actor, room: TelemedicineRoom) -> TelemedicineRoom:
    validate_professional_access(actor=actor, room=room)
    provider = get_telemedicine_provider()
    try:
        provider.close_room(room_name=room.provider_room_name)
    except TelemedicineProviderError:
        # O domínio ainda precisa ser fechado; a reconciliação operacional pode
        # tentar novamente sem manter o paciente com acesso válido.
        pass

    with transaction.atomic():
        locked = TelemedicineRoom.objects.select_for_update().get(pk=room.pk)
        if locked.status not in locked.TERMINAL_STATUSES:
            locked.transition_to(TelemedicineRoom.Status.FINISHED, save=False)
        locked.revoked_at = timezone.now()
        locked.closed_by = actor
        locked.save()
        locked.invitations.filter(revoked_at__isnull=True).update(
            revoked_at=timezone.now(),
            updated_at=timezone.now(),
        )
        return locked


def remove_telemedicine_participant(
    *,
    actor,
    room: TelemedicineRoom,
    identity: str,
) -> None:
    validate_professional_access(actor=actor, room=room)
    if not identity.startswith(f"telemed:{room.public_id.hex}:"):
        raise TelemedicineAccessDeniedError("Participante inválido para esta sala.")
    provider = get_telemedicine_provider()
    try:
        provider.remove_participant(
            room_name=room.provider_room_name,
            identity=identity,
        )
    except TelemedicineProviderError as exc:
        raise TelemedicineProviderUnavailableError(
            "Não foi possível remover o participante."
        ) from exc


def expire_telemedicine_rooms(*, batch_size: int = 100) -> int:
    now = timezone.now()
    expired_ids = list(
        TelemedicineRoom.objects.filter(
            expires_at__lte=now,
            revoked_at__isnull=True,
            status__in=[
                TelemedicineRoom.Status.PENDING,
                TelemedicineRoom.Status.AVAILABLE,
                TelemedicineRoom.Status.WAITING,
            ],
        )
        .order_by("expires_at")
        .values_list("pk", flat=True)[:batch_size]
    )
    if not expired_ids:
        return 0

    with transaction.atomic():
        rooms = TelemedicineRoom.objects.select_for_update().filter(
            pk__in=expired_ids
        )
        count = 0
        for room in rooms:
            if room.status not in room.TERMINAL_STATUSES:
                room.transition_to(TelemedicineRoom.Status.EXPIRED, save=False)
            room.revoked_at = now
            room.save()
            room.invitations.filter(revoked_at__isnull=True).update(
                revoked_at=now,
                updated_at=now,
            )
            count += 1
        return count
