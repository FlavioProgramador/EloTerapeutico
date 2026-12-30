"""Cadastro da assinatura do profissional, sempre a da própria pessoa na clínica ativa."""

from __future__ import annotations

from typing import Any

from django.db import transaction

from apps.documents.models import ProfessionalSignature
from apps.organizations.services.audit import audit_organization_action

from .signature_ink import ink_from_strokes, ink_from_upload


def signature_of(*, user, organization) -> ProfessionalSignature | None:
    return ProfessionalSignature.objects.filter(user=user, organization=organization).first()


def _audit(*, actor, organization, operation: str, request) -> None:
    audit_organization_action(
        action="UPDATE", actor=actor, organization=organization, request=request, metadata={"operation": operation}
    )


def save_signature(
    *, actor, organization, drawing: Any = None, upload=None, request=None
) -> ProfessionalSignature:
    image = ink_from_upload(upload) if upload is not None else ink_from_strokes(drawing)
    with transaction.atomic():
        signature, _ = ProfessionalSignature.objects.update_or_create(
            user=actor, organization=organization, defaults={"image": image}
        )
        _audit(actor=actor, organization=organization, operation="professional_signature_saved", request=request)
    return signature


@transaction.atomic
def remove_signature(*, actor, organization, request=None) -> None:
    """Documentos já emitidos guardam a própria cópia e não mudam."""

    deleted, _ = ProfessionalSignature.objects.filter(user=actor, organization=organization).delete()
    if deleted:
        _audit(actor=actor, organization=organization, operation="professional_signature_removed", request=request)
