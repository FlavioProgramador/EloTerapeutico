"""Comunicações transacionais do sistema para destinos controlados."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from apps.communications.models import Communication, CommunicationRecipient
from apps.communications.services.creation import _resolve_organization, ensure_default_channels
from apps.communications.services.email_layout import render_branded_email
from apps.communications.services.privacy import mask_email


@transaction.atomic
def create_system_email(
    *,
    owner,
    created_by,
    destination: str,
    subject: str,
    body: str,
    idempotency_key: str,
    source_object_type: str = "",
    source_object_id: str = "",
    organization=None,
    body_html: str | None = None,
):
    """Cria e enfileira e-mail operacional sem associá-lo a um paciente.

    ``organization`` é obrigatório no modelo; quando não vem, é a organização
    padrão do ``owner``.
    """

    normalized_destination = destination.strip().lower()
    if not normalized_destination or "@" not in normalized_destination:
        raise ValueError("Destino de e-mail inválido.")
    normalized_key = idempotency_key[:160]
    existing = Communication.objects.filter(
        owner=owner,
        idempotency_key=normalized_key,
    ).first()
    if existing is not None:
        return existing

    organization = _resolve_organization(owner=owner, organization=organization)
    ensure_default_channels(owner, organization=organization)
    communication = Communication.objects.create(
        organization=organization,
        owner=owner,
        created_by=created_by,
        channel=Communication.Channel.EMAIL,
        category=Communication.Category.SYSTEM_NOTIFICATION,
        status=Communication.Status.QUEUED,
        subject=subject[:255],
        body=body,
        # Sem HTML próprio, o texto vira parágrafos no layout padrão do Elo.
        body_html=body_html
        or render_branded_email(
            title=subject,
            paragraphs=[part.strip() for part in body.split("\n\n") if part.strip()],
        ),
        queued_at=timezone.now(),
        idempotency_key=normalized_key,
        source_event="system_notification",
        source_object_type=source_object_type[:80],
        source_object_id=source_object_id[:80],
        metadata={"controlled_system_destination": True},
    )
    CommunicationRecipient.objects.create(
        communication=communication,
        recipient_type=CommunicationRecipient.RecipientType.USER,
        name="Membro convidado",
        destination=normalized_destination,
        destination_masked=mask_email(normalized_destination),
        channel=Communication.Channel.EMAIL,
        status=CommunicationRecipient.Status.READY,
    )
    return communication


__all__ = ["create_system_email"]
