"""Signals que geram as notificações internas do Elo.

Os handlers só observam transições de estado (status, ``signed_at``, senha...)
e entregam o trabalho para ``services.system_notifications`` depois do commit,
com ``robust=True``: uma falha ao notificar nunca desfaz a operação principal.
"""

from __future__ import annotations

from functools import partial

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models.signals import post_delete, post_save, pre_save
from django.dispatch import receiver
from django.utils import timezone

from apps.billing.models import Subscription
from apps.communications.services import system_notifications as notify
from apps.documents.models import GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.scheduling.models import Appointment
from apps.users.models import AuthSession, MFADevice

User = get_user_model()

_STATE_ATTR = "_system_notification_previous"


def _capture(sender, instance, fields: tuple[str, ...], update_fields, raw) -> None:
    """Guarda o estado anterior só quando o ``save`` pode mudar esses campos."""

    previous = None
    touches = update_fields is None or bool(set(fields) & set(update_fields))
    if not raw and instance.pk and touches:
        previous = sender._base_manager.filter(pk=instance.pk).values(*fields).first()
    setattr(instance, _STATE_ATTR, previous)


def _previous(instance) -> dict | None:
    return getattr(instance, _STATE_ATTR, None)


def _after_commit(func, **kwargs) -> None:
    transaction.on_commit(partial(func, **kwargs), robust=True)


# Agenda -----------------------------------------------------------------


@receiver(pre_save, sender=Appointment, dispatch_uid="notifications.appointment.capture")
def capture_appointment_state(sender, instance, raw=False, update_fields=None, **kwargs):
    _capture(sender, instance, ("start_time", "status"), update_fields, raw)


@receiver(post_save, sender=Appointment, dispatch_uid="notifications.appointment.notify")
def notify_appointment_team_changes(
    sender, instance, created, raw=False, update_fields=None, **kwargs
):
    if raw:
        return
    if created:
        change = (
            "rescheduled"
            if instance.origin == Appointment.Origin.RESCHEDULE
            else "created"
        )
        _after_commit(
            notify.notify_appointment_changed_by_team,
            appointment=instance,
            change=change,
            actor=instance.created_by,
        )
        return
    previous = _previous(instance)
    if not previous:
        return
    # Só atribuímos a mudança a alguém quando este save gravou o updated_by;
    # saves parciais (ex.: confirmação pelo link público) mantêm o valor antigo.
    attributed = update_fields is None or "updated_by" in update_fields
    actor = instance.updated_by if attributed else None
    if actor is None:
        return
    if (
        previous["status"] != instance.status
        and instance.status == Appointment.Status.CANCELLED
    ):
        change = "cancelled"
    elif (
        previous["start_time"] != instance.start_time
        and instance.status != Appointment.Status.CANCELLED
    ):
        change = "rescheduled"
    else:
        return
    _after_commit(
        notify.notify_appointment_changed_by_team,
        appointment=instance,
        change=change,
        actor=actor,
    )


# Financeiro --------------------------------------------------------------


@receiver(pre_save, sender=FinancialTransaction, dispatch_uid="notifications.finance.capture")
def capture_financial_state(sender, instance, raw=False, update_fields=None, **kwargs):
    _capture(sender, instance, ("payment_status",), update_fields, raw)


@receiver(post_save, sender=FinancialTransaction, dispatch_uid="notifications.finance.notify")
def notify_financial_changes(sender, instance, created, raw=False, **kwargs):
    previous = _previous(instance)
    if raw or created or not previous:
        return
    if instance.transaction_type != FinancialTransaction.TransactionType.INCOME:
        return
    became_paid = (
        previous["payment_status"] != instance.payment_status
        and instance.payment_status == FinancialTransaction.PaymentStatus.PAID
    )
    if became_paid:
        _after_commit(
            notify.notify_payment_received,
            financial_transaction=instance,
            actor=getattr(instance, "_notification_actor", None),
        )


# Documentos --------------------------------------------------------------


@receiver(pre_save, sender=GeneratedDocument, dispatch_uid="notifications.document.capture")
def capture_document_state(sender, instance, raw=False, update_fields=None, **kwargs):
    _capture(sender, instance, ("signed_at",), update_fields, raw)


@receiver(post_save, sender=GeneratedDocument, dispatch_uid="notifications.document.notify")
def notify_document_changes(sender, instance, created, raw=False, **kwargs):
    if raw or instance.signed_at is None:
        return
    previous = _previous(instance)
    if created or (previous and previous["signed_at"] is None):
        _after_commit(notify.notify_document_signed, document=instance)


# Assinatura do Elo -------------------------------------------------------


@receiver(pre_save, sender=Subscription, dispatch_uid="notifications.subscription.capture")
def capture_subscription_state(sender, instance, raw=False, update_fields=None, **kwargs):
    _capture(sender, instance, ("status",), update_fields, raw)


@receiver(post_save, sender=Subscription, dispatch_uid="notifications.subscription.notify")
def notify_subscription_changes(sender, instance, created, raw=False, **kwargs):
    previous = _previous(instance)
    if raw or created or not previous or previous["status"] == instance.status:
        return
    _after_commit(
        notify.notify_subscription_status_changed,
        subscription=instance,
        previous_status=previous["status"],
    )


# Segurança da conta ------------------------------------------------------


@receiver(post_save, sender=AuthSession, dispatch_uid="notifications.security.login")
def notify_new_session(sender, instance, created, raw=False, **kwargs):
    if raw or not created:
        return
    _after_commit(notify.notify_new_login, session=instance)


@receiver(pre_save, sender=MFADevice, dispatch_uid="notifications.security.mfa_capture")
def capture_mfa_state(sender, instance, raw=False, update_fields=None, **kwargs):
    _capture(sender, instance, ("confirmed_at",), update_fields, raw)


@receiver(post_save, sender=MFADevice, dispatch_uid="notifications.security.mfa_enabled")
def notify_mfa_enabled(sender, instance, created, raw=False, **kwargs):
    if raw or instance.confirmed_at is None:
        return
    previous = _previous(instance)
    if created or (previous and previous["confirmed_at"] is None):
        _after_commit(
            notify.notify_mfa_changed,
            user=instance.user,
            enabled=True,
            reference=instance.confirmed_at.isoformat(),
        )


@receiver(post_delete, sender=MFADevice, dispatch_uid="notifications.security.mfa_disabled")
def notify_mfa_disabled(sender, instance, **kwargs):
    if instance.confirmed_at is None:
        return
    _after_commit(
        notify.notify_mfa_changed,
        user=instance.user,
        enabled=False,
        reference=timezone.now().isoformat(),
    )


@receiver(post_save, sender=User, dispatch_uid="notifications.security.password_changed")
def notify_password_change(sender, instance, created, raw=False, **kwargs):
    # ``_password`` só fica preenchido quando ``set_password`` recebeu uma senha
    # nova. O upgrade automático de hash no login zera esse campo antes de salvar
    # e, por isso, não conta como troca de senha.
    if raw or created or getattr(instance, "_password", None) is None:
        return
    _after_commit(notify.notify_password_changed, user=instance)
