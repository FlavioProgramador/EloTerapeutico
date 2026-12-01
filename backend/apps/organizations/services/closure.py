"""Encerramento da conta: pedido com 30 dias para desistir, sem apagar dados."""

from __future__ import annotations

import logging
from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.organizations.models import Organization, OrganizationClosureRequest, OrganizationMembership
from apps.organizations.permissions import owner_q

from .audit import audit_organization_action

logger = logging.getLogger(__name__)

GRACE_DAYS = 30


def pending_closure(organization) -> OrganizationClosureRequest | None:
    return OrganizationClosureRequest.objects.filter(
        organization=organization, status=OrganizationClosureRequest.Status.PENDING
    ).first()


def _same_name(typed: str, name: str) -> bool:
    return " ".join(typed.split()).casefold() == " ".join(name.split()).casefold()


def _owns_another_clinic(owner, organization) -> bool:
    closing = OrganizationClosureRequest.objects.filter(
        status=OrganizationClosureRequest.Status.PENDING
    ).values("organization")
    return (
        OrganizationMembership.objects.filter(
            owner_q(),
            user=owner,
            status=OrganizationMembership.Status.ACTIVE,
            organization__status=Organization.Status.ACTIVE,
        )
        .exclude(organization=organization)
        .exclude(organization__in=closing)
        .exists()
    )


def _cancel_renewal(owner, organization) -> bool:
    from apps.billing.models import Subscription
    from apps.billing.services.subscriptions import get_current_subscription, schedule_subscription_cancellation

    # A assinatura é da pessoa: se ela tem outra clínica em uso, a renovação continua.
    if _owns_another_clinic(owner, organization):
        return False
    subscription = get_current_subscription(owner)
    if (
        subscription is None
        or subscription.cancel_at_period_end
        or subscription.status not in {Subscription.Status.ACTIVE, Subscription.Status.PAST_DUE}
    ):
        return False
    schedule_subscription_cancellation(owner)
    return True


def _notify(closure: OrganizationClosureRequest) -> None:
    recipient = getattr(settings, "PRIVACY_CONTACT_EMAIL", "") or getattr(settings, "DEFAULT_FROM_EMAIL", "")
    if not recipient:
        return
    try:
        send_mail(
            "Pedido de encerramento de clínica — Elo Terapêutico",
            (
                f"Pedido #{closure.pk}, prazo de desistência até {timezone.localtime(closure.effective_at):%d/%m/%Y}.\n"
                "Analise no Django Admin (Organizações › Pedidos de encerramento). "
                "Verifique pacientes e prontuários sob guarda antes de concluir."
            ),
            settings.DEFAULT_FROM_EMAIL,
            [recipient],
        )
    except Exception as exc:
        logger.warning("closure_request_notification_failed", extra={"exception_type": exc.__class__.__name__})


@transaction.atomic
def request_closure(
    *, actor, organization, name: str, password: str, reason: str = "", request=None
) -> OrganizationClosureRequest:
    if not _same_name(name, organization.name):
        raise ValidationError({"name": "O nome não confere com o da clínica."})
    if actor.has_usable_password() and not actor.check_password(password):
        raise ValidationError({"password": "Senha incorreta."})  # nosec B105
    try:
        with transaction.atomic():
            closure = OrganizationClosureRequest.objects.create(
                organization=organization,
                requested_by=actor,
                reason=reason[:1000],
                effective_at=timezone.now() + timedelta(days=GRACE_DAYS),
            )
    except IntegrityError as exc:
        raise ValidationError("Já existe um pedido de encerramento.") from exc
    if _cancel_renewal(actor, organization):
        closure.renewal_canceled = True
        closure.save(update_fields=["renewal_canceled"])
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=organization,
        request=request,
        metadata={"operation": "closure_requested"},
    )
    transaction.on_commit(lambda: _notify(closure))
    return closure


@transaction.atomic
def give_up_closure(*, actor, organization, request=None) -> bool:
    """Desiste do encerramento. Devolve se a renovação da assinatura foi retomada."""

    from apps.billing.services.subscriptions import get_current_subscription, resume_subscription_cancellation

    closure = (
        OrganizationClosureRequest.objects.select_for_update()
        .filter(organization=organization, status=OrganizationClosureRequest.Status.PENDING)
        .first()
    )
    if closure is None:
        raise ValidationError("Não há pedido de encerramento.")
    closure.status = OrganizationClosureRequest.Status.CANCELED
    closure.resolved_at = timezone.now()
    closure.save(update_fields=["status", "resolved_at"])
    resumed = False
    # Só volta a renovar a assinatura que este pedido, desta pessoa, cancelou.
    if closure.renewal_canceled and closure.requested_by_id == actor.pk:
        subscription = get_current_subscription(actor)
        if subscription is not None and subscription.cancel_at_period_end:
            resume_subscription_cancellation(actor)
            resumed = True
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=organization,
        request=request,
        metadata={"operation": "closure_given_up"},
    )
    return resumed
