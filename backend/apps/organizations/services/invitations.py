"""Casos de uso de convites com token persistido somente como hash."""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from apps.organizations.exceptions import (
    InvitationAlreadyUsedError,
    InvitationEmailMismatchError,
    InvitationExpiredError,
    InvitationInvalidError,
    InvitationRevokedError,
    OrganizationPermissionError,
    OrganizationRuleError,
)
from apps.organizations.integrations.communications import enqueue_invitation_email
from apps.organizations.models import OrganizationInvitation, OrganizationMembership
from apps.organizations.permissions import is_owner
from apps.organizations.selectors import get_invitation_by_hash
from apps.users.services.email_verification import mark_verified, require_verified_email

from .audit import audit_organization_action


def hash_invitation_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


@transaction.atomic
def create_invitation(
    *, actor, organization, email: str, role: str, request=None
) -> tuple[OrganizationInvitation, str]:
    require_verified_email(actor)
    normalized_email = email.strip().lower()
    if role == OrganizationMembership.Role.OWNER:
        actor_membership = OrganizationMembership.objects.get(
            organization=organization,
            user=actor,
            status=OrganizationMembership.Status.ACTIVE,
        )
        if not is_owner(actor_membership):
            raise OrganizationPermissionError("Somente um proprietário pode convidar outro proprietário.")
    if OrganizationMembership.objects.filter(
        organization=organization,
        user__email__iexact=normalized_email,
    ).exclude(status=OrganizationMembership.Status.REVOKED).exists():
        raise OrganizationRuleError("Este usuário já pertence à organização.")

    raw_token = secrets.token_urlsafe(48)
    invitation = OrganizationInvitation.objects.create(
        organization=organization,
        email=normalized_email,
        role=role,
        token_hash=hash_invitation_token(raw_token),
        expires_at=timezone.now() + timedelta(days=7),
        invited_by=actor,
    )
    transaction.on_commit(
        lambda: enqueue_invitation_email(invitation=invitation, raw_token=raw_token)
    )
    audit_organization_action(
        action="CREATE",
        actor=actor,
        organization=organization,
        request=request,
        metadata={"invitation_id": str(invitation.pk), "role": role},
    )
    return invitation, raw_token


@transaction.atomic
def resend_invitation(
    *, actor, invitation: OrganizationInvitation, request=None
) -> tuple[OrganizationInvitation, str]:
    require_verified_email(actor)
    locked = OrganizationInvitation.objects.select_for_update().get(pk=invitation.pk)
    if locked.status != OrganizationInvitation.Status.PENDING:
        raise InvitationAlreadyUsedError()
    raw_token = secrets.token_urlsafe(48)
    locked.token_hash = hash_invitation_token(raw_token)
    locked.expires_at = timezone.now() + timedelta(days=7)
    locked.save(update_fields=["token_hash", "expires_at", "updated_at"])
    transaction.on_commit(
        lambda: enqueue_invitation_email(invitation=locked, raw_token=raw_token)
    )
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=locked.organization,
        request=request,
        metadata={"invitation_id": str(locked.pk), "resent": True},
    )
    return locked, raw_token


@transaction.atomic
def revoke_invitation(*, actor, invitation: OrganizationInvitation, request=None):
    locked = OrganizationInvitation.objects.select_for_update().get(pk=invitation.pk)
    if locked.status != OrganizationInvitation.Status.PENDING:
        raise InvitationAlreadyUsedError()
    locked.status = OrganizationInvitation.Status.REVOKED
    locked.revoked_at = timezone.now()
    locked.save(update_fields=["status", "revoked_at", "updated_at"])
    audit_organization_action(
        action="DELETE",
        actor=actor,
        organization=locked.organization,
        request=request,
        metadata={"invitation_id": str(locked.pk), "soft_delete": True},
    )
    return locked


@transaction.atomic
def accept_invitation(*, actor, raw_token: str, request=None) -> OrganizationMembership:
    token_hash = hash_invitation_token(raw_token)
    try:
        invitation = get_invitation_by_hash(token_hash=token_hash)
    except OrganizationInvitation.DoesNotExist as exc:
        raise InvitationInvalidError() from exc

    locked = OrganizationInvitation.objects.select_for_update().get(pk=invitation.pk)
    if locked.status == OrganizationInvitation.Status.REVOKED:
        raise InvitationRevokedError()
    if locked.status == OrganizationInvitation.Status.EXPIRED:
        raise InvitationExpiredError()
    if locked.status != OrganizationInvitation.Status.PENDING:
        raise InvitationAlreadyUsedError()
    if locked.expires_at <= timezone.now():
        locked.status = OrganizationInvitation.Status.EXPIRED
        locked.save(update_fields=["status", "updated_at"])
        raise InvitationExpiredError()
    if actor.email.casefold() != locked.email.casefold():
        raise InvitationEmailMismatchError()
    # O link do convite só chegou neste e-mail.
    mark_verified(actor)

    membership, _ = OrganizationMembership.objects.update_or_create(
        organization=locked.organization,
        user=actor,
        defaults={
            "role": locked.role,
            "status": OrganizationMembership.Status.ACTIVE,
            "invited_by": locked.invited_by,
            "joined_at": timezone.now(),
        },
    )
    if not OrganizationMembership.objects.filter(user=actor, is_default=True).exists():
        membership.is_default = True
        membership.save(update_fields=["is_default", "updated_at"])

    locked.status = OrganizationInvitation.Status.ACCEPTED
    locked.accepted_by = actor
    locked.accepted_at = timezone.now()
    locked.save(
        update_fields=["status", "accepted_by", "accepted_at", "updated_at"]
    )
    audit_organization_action(
        action="CREATE",
        actor=actor,
        organization=locked.organization,
        request=request,
        metadata={"membership_id": str(membership.pk)},
    )
    return membership


def expire_invitations() -> int:
    return OrganizationInvitation.objects.filter(
        status=OrganizationInvitation.Status.PENDING,
        expires_at__lte=timezone.now(),
    ).update(status=OrganizationInvitation.Status.EXPIRED)


def _mask(email: str) -> str:
    name, _, domain = email.partition("@")
    visible = name[:2] if len(name) > 3 else name[:1]
    return f"{visible}{'•' * min(6, max(3, len(name) - len(visible)))}@{domain}"


def preview_invitation(*, raw_token: str, user=None) -> dict:
    """O que a tela de convite pode mostrar antes do aceite.

    Quem tem o token recebeu o e-mail; mesmo assim o endereço vai mascarado e
    nada além de equipe, papel, quem convidou e validade é exposto.
    """

    try:
        invitation = get_invitation_by_hash(token_hash=hash_invitation_token(raw_token))
    except OrganizationInvitation.DoesNotExist:
        return {"status": "invalid"}
    status = invitation.status
    if status == OrganizationInvitation.Status.PENDING and invitation.expires_at <= timezone.now():
        status = OrganizationInvitation.Status.EXPIRED
    authenticated = bool(user is not None and getattr(user, "is_authenticated", False))
    return {
        "status": str(status),
        "organization_name": invitation.organization.name,
        "role": invitation.role,
        "role_label": invitation.get_role_display(),
        "invited_by": (getattr(invitation.invited_by, "full_name", "") or "").strip(),
        "email_masked": _mask(invitation.email),
        "expires_at": invitation.expires_at,
        "signed_in_as": user.email if authenticated else None,
        "matches_current_user": authenticated and user.email.casefold() == invitation.email.casefold(),
    }
