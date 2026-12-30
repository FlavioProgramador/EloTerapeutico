"""Notificações internas geradas por eventos do sistema.

Cada função aqui recebe o objeto de domínio já salvo e decide se o
profissional precisa ser avisado. Regras comuns:

- o texto nunca leva conteúdo clínico nem nome de paciente: só o tipo do
  evento, datas, valores e o nome de quem da equipe agiu;
- toda notificação tem ``deduplication_key``, então repetir o evento (um
  ``save`` a mais, uma tarefa que roda duas vezes) não gera duplicata;
- uma falha ao notificar nunca derruba a operação principal: o erro vai para o
  log, sem dados sensíveis.
"""

from __future__ import annotations

import logging
import math
from datetime import timedelta
from decimal import Decimal
from typing import Any

from django.utils import timezone

from apps.organizations.permissions import ALL, front_desk_q, scope_q

from ..models import InAppNotification
from .notifications import create_notification

logger = logging.getLogger(__name__)

AGENDA_URL = "/dashboard/agenda"
FINANCIAL_URL = "/dashboard/financeiro"
DOCUMENTS_URL = "/dashboard/documentos?tab=generated"
BILLING_URL = "/dashboard/assinatura"
SECURITY_URL = "/dashboard/configuracoes?tab=security"

TRIAL_WARNING_DAYS = (3, 1)
OVERDUE_LOOKBACK_DAYS = 7


def _notify(**kwargs: Any) -> InAppNotification | None:
    try:
        return create_notification(**kwargs)
    except Exception:
        logger.warning(
            "system_notification_failed",
            extra={"event_type": kwargs.get("event_type", "")},
            exc_info=True,
        )
        return None


def _first_name(user) -> str:
    name = (getattr(user, "full_name", "") or "").strip()
    return name.split()[0] if name else "Alguém da equipe"


def _when(value) -> str:
    local = timezone.localtime(value)
    return f"{local:%d/%m} às {local:%H:%M}"


def _money(value) -> str:
    amount = Decimal(str(value or 0)).quantize(Decimal("0.01"))
    formatted = f"{amount:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
    return f"R$ {formatted}"


def appointment_agenda_url(appointment) -> str:
    local = timezone.localtime(appointment.start_time)
    return f"{AGENDA_URL}?date={local:%Y-%m-%d}&view=day"


# Agenda -----------------------------------------------------------------


def notify_appointment_changed_by_team(*, appointment, change: str, actor) -> None:
    """Avisa o terapeuta quando outra pessoa da equipe mexe na agenda dele.

    ``change`` é ``created``, ``rescheduled`` ou ``cancelled``. Ações do próprio
    terapeuta não geram aviso.
    """

    therapist = appointment.therapist
    if actor is None or therapist is None or actor.pk == therapist.pk:
        return
    who = _first_name(actor)
    when = _when(appointment.start_time)
    is_series = bool(
        appointment.recurrence_id
        and appointment.origin == appointment.Origin.RECURRENCE
    )
    if change == "created":
        if is_series:
            title = "Sessões recorrentes agendadas"
            message = f"{who} agendou uma série de sessões a partir de {when}."
            key = f"recurrence:{appointment.recurrence_id}"
        else:
            title = "Nova sessão na sua agenda"
            message = f"{who} agendou uma sessão para {when}."
            key = str(appointment.pk)
        event_type = "appointment.created_by_team"
        priority = InAppNotification.Priority.NORMAL
    elif change == "rescheduled":
        title = "Sessão remarcada"
        message = f"{who} remarcou uma sessão para {when}."
        event_type = "appointment.rescheduled_by_team"
        key = f"{appointment.pk}:{appointment.start_time.isoformat()}"
        priority = InAppNotification.Priority.NORMAL
    elif change == "cancelled":
        title = "Sessão cancelada"
        message = f"{who} cancelou a sessão de {when}."
        event_type = "appointment.cancelled_by_team"
        key = str(appointment.pk)
        priority = InAppNotification.Priority.HIGH
    else:
        return
    _notify(
        organization=appointment.organization,
        owner=therapist,
        recipient=therapist,
        actor=actor,
        title=title,
        message=message,
        event_type=event_type,
        category=InAppNotification.Category.AGENDA,
        priority=priority,
        internal_url=appointment_agenda_url(appointment),
        action_label="Abrir agenda",
        metadata={"source": "team"},
        deduplication_key=f"{event_type}:{key}",
    )


# Financeiro --------------------------------------------------------------


def notify_payment_received(*, financial_transaction, actor) -> None:
    """Avisa o terapeuta quando alguém da equipe registra um recebimento dele."""

    therapist = financial_transaction.therapist
    if actor is None or therapist is None or actor.pk == therapist.pk:
        return
    _notify(
        organization=financial_transaction.organization,
        owner=therapist,
        recipient=therapist,
        actor=actor,
        title="Pagamento recebido",
        message=(
            f"{_first_name(actor)} registrou o recebimento de "
            f"{_money(financial_transaction.amount)}."
        ),
        event_type="financial.payment_received",
        category=InAppNotification.Category.FINANCIAL,
        internal_url=FINANCIAL_URL,
        action_label="Abrir financeiro",
        deduplication_key=f"financial.payment_received:{financial_transaction.pk}",
    )


def notify_overdue_charges(*, today=None) -> int:
    """Avisa uma vez por cobrança que venceu nos últimos dias e segue em aberto."""

    from apps.finances.models import FinancialTransaction

    today = today or timezone.localdate()
    charges = (
        FinancialTransaction.objects.filter(
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            payment_status__in=[
                FinancialTransaction.PaymentStatus.PENDING,
                FinancialTransaction.PaymentStatus.PARTIAL,
            ],
            due_date__lt=today,
            due_date__gte=today - timedelta(days=OVERDUE_LOOKBACK_DAYS),
        )
        .select_related("organization", "therapist")
        .order_by("due_date", "pk")
    )
    created = 0
    for charge in charges.iterator(chunk_size=200):
        outstanding = Decimal(str(charge.amount)) - Decimal(str(charge.paid_amount or 0))
        notification = _notify(
            organization=charge.organization,
            owner=charge.therapist,
            recipient=charge.therapist,
            title="Cobrança vencida",
            message=(
                f"Uma cobrança de {_money(outstanding)} venceu em "
                f"{charge.due_date:%d/%m} e continua em aberto."
            ),
            event_type="financial.charge_overdue",
            category=InAppNotification.Category.FINANCIAL,
            priority=InAppNotification.Priority.HIGH,
            internal_url=FINANCIAL_URL,
            action_label="Ver cobranças",
            deduplication_key=f"financial.charge_overdue:{charge.pk}",
        )
        if notification is not None:
            created += 1
    return created


_REVERSAL_TEXT = {
    "refunded": ("Pagamento estornado", "O Mercado Pago estornou um pagamento online de {amount}. {outcome}"),
    "charged_back": (
        "Contestação perdida",
        "O pagador contestou um pagamento online de {amount} e o Mercado Pago devolveu o valor. {outcome}",
    ),
    "partially_refunded": (
        "Estorno parcial",
        "O Mercado Pago devolveu {amount} de um pagamento online. A cobrança continua paga: revise o valor.",
    ),
    "disputed": (
        "Pagamento em contestação",
        "O pagador abriu uma contestação de um pagamento online de {amount}. Acompanhe no Mercado Pago.",
    ),
}


def _team(organization, therapist, members) -> list:
    """Terapeuta do caso e os membros ativos do grupo pedido (sem repetir)."""

    from apps.organizations.models import OrganizationMembership

    people = {}
    if therapist is not None:
        people[therapist.pk] = therapist
    memberships = OrganizationMembership.objects.filter(
        members,
        organization=organization,
        status=OrganizationMembership.Status.ACTIVE,
    ).select_related("user")
    for membership in memberships:
        people.setdefault(membership.user_id, membership.user)
    return list(people.values())


def _financial_team(organization, therapist) -> list:
    return _team(organization, therapist, scope_q("finances", ALL))


def _agenda_team(organization, therapist) -> list:
    return _team(organization, therapist, front_desk_q())

def notify_online_payment_reversed(*, online_payment, kind: str, amount, reverted: bool) -> int:
    """Avisa a equipe de estorno, contestação ou estorno parcial feito no Mercado Pago."""

    title, template = _REVERSAL_TEXT[kind]
    outcome = (
        "A cobrança foi marcada como estornada."
        if reverted
        else "A cobrança não foi alterada: confira e ajuste no Financeiro."
    )
    message = template.format(amount=_money(amount), outcome=outcome)
    return _warn_financial_team(online_payment, kind=kind, title=title, message=message, amount=amount)


def notify_online_payment_excess(*, online_payment, amount) -> int:
    """Avisa que o pagador pagou além do que faltava: a diferença precisa ser devolvida."""

    return _warn_financial_team(
        online_payment,
        kind="excess",
        title="Pagamento a mais",
        message=(
            f"Um pagamento online trouxe {_money(amount)} além do que faltava na cobrança. "
            "Devolva a diferença pelo Mercado Pago."
        ),
        amount=amount,
    )


def _warn_financial_team(online_payment, *, kind: str, title: str, message: str, amount) -> int:
    charge = online_payment.financial_transaction
    created = 0
    for person in _financial_team(online_payment.organization, charge.therapist):
        notification = _notify(
            organization=online_payment.organization,
            owner=charge.therapist or person,
            recipient=person,
            title=title,
            message=message,
            event_type=f"financial.online_payment_{kind}",
            category=InAppNotification.Category.FINANCIAL,
            priority=InAppNotification.Priority.HIGH,
            internal_url=FINANCIAL_URL,
            action_label="Abrir financeiro",
            deduplication_key=f"financial.online_payment_{kind}:{online_payment.pk}:{amount}:{person.pk}",
        )
        if notification is not None:
            created += 1
    return created


def notify_online_booking(*, booking, confirmed: bool, no_room: bool = False) -> int:
    """Avisa terapeuta e recepção de um pedido (ou sessão confirmada) vindo do agendamento online."""

    when = _when(booking.start_time)
    if confirmed:
        title = "Nova sessão agendada online"
        message = f"Uma sessão foi agendada pela página pública para {when}."
        event = "agenda.online_booking_confirmed"
    else:
        title = "Pedido de agendamento online"
        message = f"Há um pedido de sessão para {when} aguardando aprovação."
        if no_room:
            message += " O limite de pacientes do plano foi atingido: libere uma vaga ou faça upgrade para confirmar."
        event = "agenda.online_booking_requested"
    created = 0
    for person in _agenda_team(booking.organization, booking.therapist):
        notification = _notify(
            organization=booking.organization,
            owner=booking.therapist,
            recipient=person,
            title=title,
            message=message,
            event_type=event,
            category=InAppNotification.Category.AGENDA,
            priority=InAppNotification.Priority.NORMAL if confirmed else InAppNotification.Priority.HIGH,
            internal_url=f"{AGENDA_URL}/agendamento-online",
            action_label="Ver pedidos" if not confirmed else "Abrir agenda",
            deduplication_key=f"{event}:{booking.pk}:{person.pk}",
        )
        if notification is not None:
            created += 1
    return created


# Documentos --------------------------------------------------------------


def _notify_signature(*, document, title: str, message: str, event_type: str, key: str) -> None:
    _notify(
        organization=document.organization,
        owner=document.professional,
        recipient=document.professional,
        title=title,
        message=message,
        event_type=event_type,
        category=InAppNotification.Category.DOCUMENTS,
        internal_url=DOCUMENTS_URL,
        action_label="Ver documentos",
        metadata={"document_public_id": str(document.public_id)},
        deduplication_key=key,
    )


def notify_document_signed(*, document) -> None:
    """Avisa o profissional que o paciente (ou o responsável) assinou. Sem nome no aviso."""

    _notify_signature(
        document=document,
        title="Documento assinado",
        message=f"O documento {document.document_number} foi assinado. A versão final já pode ser baixada.",
        event_type="document.signed",
        key=f"document.signed:{document.pk}",
    )


def notify_signature_declined(*, signature) -> None:
    document = signature.document
    _notify_signature(
        document=document,
        title="Assinatura recusada",
        message=f"A assinatura do documento {document.document_number} foi recusada. Veja o motivo em Documentos.",
        event_type="document.signature_declined",
        key=f"document.signature_declined:{signature.pk}",
    )


def notify_patient_task_answered(*, task) -> None:
    """O paciente respondeu a uma tarefa no portal. Sem nome nem conteúdo no aviso."""

    _notify(
        organization=task.organization,
        owner=task.created_by,
        recipient=task.created_by,
        title="Tarefa respondida",
        message="Um paciente respondeu a uma tarefa pelo portal. Veja no prontuário.",
        event_type="records.task_answered",
        category=InAppNotification.Category.RECORDS,
        internal_url=f"/dashboard/records/{task.patient_id}?tab=tasks",
        action_label="Ver tarefa",
        deduplication_key=f"records.task_answered:{task.pk}:{task.responded_at:%Y%m%d%H%M%S}",
    )


# Assinatura do Elo -------------------------------------------------------

_SUBSCRIPTION_EVENTS: dict[str, dict[str, str]] = {
    "ACTIVE": {
        "event_type": "billing.subscription_active",
        "title": "Assinatura ativa",
        "message": "O pagamento foi confirmado e sua assinatura do Elo está ativa.",
        "priority": InAppNotification.Priority.NORMAL,
        "action_label": "Ver assinatura",
    },
    "PAST_DUE": {
        "event_type": "billing.subscription_past_due",
        "title": "Pagamento da assinatura em atraso",
        "message": (
            "Não identificamos o pagamento da sua assinatura. Regularize para "
            "não perder o acesso aos módulos do plano."
        ),
        "priority": InAppNotification.Priority.HIGH,
        "action_label": "Regularizar",
    },
    "SUSPENDED": {
        "event_type": "billing.subscription_suspended",
        "title": "Assinatura suspensa",
        "message": (
            "Sua assinatura foi suspensa. Seus dados continuam guardados; "
            "reative o plano para voltar a usar todos os recursos."
        ),
        "priority": InAppNotification.Priority.CRITICAL,
        "action_label": "Reativar",
    },
    "CANCELED": {
        "event_type": "billing.subscription_canceled",
        "title": "Assinatura cancelada",
        "message": "Sua assinatura foi cancelada. Seus dados continuam guardados.",
        "priority": InAppNotification.Priority.HIGH,
        "action_label": "Ver assinatura",
    },
    "EXPIRED": {
        "event_type": "billing.trial_expired",
        "title": "Período de teste encerrado",
        "message": (
            "Seu período de teste terminou. Escolha um plano para continuar "
            "usando o Elo; seus dados continuam guardados."
        ),
        "priority": InAppNotification.Priority.HIGH,
        "action_label": "Escolher plano",
    },
}


def notify_subscription_status_changed(*, subscription, previous_status: str) -> None:
    status = subscription.status
    if not previous_status or previous_status == status:
        return
    event = _SUBSCRIPTION_EVENTS.get(status)
    if event is None:
        return
    if status == "EXPIRED" and previous_status != "TRIALING":
        event = {
            **event,
            "event_type": "billing.subscription_expired",
            "title": "Assinatura expirada",
            "message": (
                "Sua assinatura expirou. Escolha um plano para voltar a usar "
                "o Elo; seus dados continuam guardados."
            ),
        }
    if status == "ACTIVE" and previous_status not in {
        "TRIALING",
        "PENDING",
        "PAST_DUE",
        "SUSPENDED",
        "EXPIRED",
    }:
        return
    period = subscription.current_period_end or subscription.updated_at
    period_key = period.date().isoformat() if period else "-"
    _notify(
        owner=subscription.user,
        recipient=subscription.user,
        title=event["title"],
        message=event["message"],
        event_type=event["event_type"],
        category=InAppNotification.Category.BILLING,
        priority=event["priority"],
        internal_url=BILLING_URL,
        action_label=event["action_label"],
        deduplication_key=f"{event['event_type']}:{subscription.pk}:{period_key}",
    )


def notify_trials_ending(*, now=None) -> int:
    """Avisa quando faltam 3 dias e quando falta 1 dia para o fim do teste."""

    from apps.billing.models import Subscription

    now = now or timezone.now()
    horizon = now + timedelta(days=max(TRIAL_WARNING_DAYS))
    trials = Subscription.objects.filter(
        status=Subscription.Status.TRIALING,
        trial_ends_at__gt=now,
        trial_ends_at__lte=horizon,
    ).select_related("user")
    created = 0
    for subscription in trials.iterator(chunk_size=200):
        seconds_left = (subscription.trial_ends_at - now).total_seconds()
        days_left = max(1, math.ceil(seconds_left / 86400))
        bucket = min(day for day in TRIAL_WARNING_DAYS if days_left <= day)
        label = "amanhã" if days_left == 1 else f"em {days_left} dias"
        notification = _notify(
            owner=subscription.user,
            recipient=subscription.user,
            title="Seu período de teste está acabando",
            message=(
                f"O teste do Elo termina {label}. Escolha um plano para "
                "continuar sem interrupção."
            ),
            event_type="billing.trial_ending",
            category=InAppNotification.Category.BILLING,
            priority=(
                InAppNotification.Priority.HIGH
                if bucket == 1
                else InAppNotification.Priority.NORMAL
            ),
            internal_url=BILLING_URL,
            action_label="Escolher plano",
            deduplication_key=f"billing.trial_ending:{subscription.pk}:{bucket}",
        )
        if notification is not None:
            created += 1
    return created


# Segurança da conta ------------------------------------------------------


def describe_user_agent(user_agent: str) -> str:
    """Resume o navegador e o sistema, sem guardar a string completa."""

    ua = user_agent or ""
    if "Edg/" in ua:
        browser = "Edge"
    elif "OPR/" in ua or "Opera" in ua:
        browser = "Opera"
    elif "Firefox/" in ua:
        browser = "Firefox"
    elif "Chrome/" in ua or "CriOS/" in ua:
        browser = "Chrome"
    elif "Safari/" in ua:
        browser = "Safari"
    else:
        browser = ""
    if "Windows" in ua:
        system = "Windows"
    elif "Android" in ua:
        system = "Android"
    elif "iPhone" in ua or "iPad" in ua:
        system = "iOS"
    elif "Mac OS X" in ua or "Macintosh" in ua:
        system = "macOS"
    elif "Linux" in ua:
        system = "Linux"
    else:
        system = ""
    if browser and system:
        return f"{browser} no {system}"
    return browser or system or "um dispositivo não identificado"


def notify_new_login(*, session) -> None:
    """Avisa sobre entrada por um navegador ainda não usado na conta.

    O primeiro acesso da conta e entradas pelo mesmo navegador de antes não
    geram aviso, para o alerta continuar significando algo.
    """

    from apps.users.models import AuthSession

    user = session.user
    if not session.user_agent:
        return
    previous = AuthSession.objects.filter(user=user, pk__lt=session.pk)
    if not previous.exists():
        return
    if previous.filter(user_agent=session.user_agent).exists():
        return
    _notify(
        owner=user,
        recipient=user,
        title="Novo acesso à sua conta",
        message=(
            f"Entrada por {describe_user_agent(session.user_agent)} em "
            f"{_when(session.created_at or timezone.now())}. Se não foi você, "
            "encerre as sessões e troque a senha."
        ),
        event_type="security.new_login",
        category=InAppNotification.Category.SECURITY,
        priority=InAppNotification.Priority.HIGH,
        internal_url=SECURITY_URL,
        action_label="Revisar sessões",
        deduplication_key=f"security.new_login:{session.public_id}",
    )


def notify_mfa_changed(*, user, enabled: bool, reference: str) -> None:
    if enabled:
        title = "Verificação em duas etapas ativada"
        message = "Sua conta agora pede o código do app autenticador ao entrar."
        priority = InAppNotification.Priority.NORMAL
        event_type = "security.mfa_enabled"
    else:
        title = "Verificação em duas etapas desativada"
        message = (
            "Sua conta deixou de pedir o código do app autenticador. Se não foi "
            "você, troque a senha agora."
        )
        priority = InAppNotification.Priority.HIGH
        event_type = "security.mfa_disabled"
    _notify(
        owner=user,
        recipient=user,
        title=title,
        message=message,
        event_type=event_type,
        category=InAppNotification.Category.SECURITY,
        priority=priority,
        internal_url=SECURITY_URL,
        action_label="Abrir segurança",
        deduplication_key=f"{event_type}:{user.pk}:{reference}",
    )


def notify_password_changed(*, user) -> None:
    now = timezone.now()
    _notify(
        owner=user,
        recipient=user,
        title="Senha alterada",
        message=(
            f"A senha da sua conta foi alterada em {_when(now)}. Se não foi "
            "você, redefina a senha e encerre as outras sessões."
        ),
        event_type="security.password_changed",
        category=InAppNotification.Category.SECURITY,
        priority=InAppNotification.Priority.HIGH,
        internal_url=SECURITY_URL,
        action_label="Abrir segurança",
        deduplication_key=f"security.password_changed:{user.pk}:{now:%Y%m%d%H%M%S}",
    )


def run_scheduled_system_notifications() -> dict[str, int]:
    return {
        "overdue_charges": notify_overdue_charges(),
        "trials_ending": notify_trials_ending(),
    }
