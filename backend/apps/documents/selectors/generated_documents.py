"""Consultas de leitura para documentos gerados."""

from __future__ import annotations

from django.db.models import Prefetch, QuerySet

from apps.documents.models import DocumentSignatureRequest, GeneratedDocument
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import ALL, OWN, has_capability, scope_for


def _owner_organization(owner):
    memberships = OrganizationMembership.objects.filter(
        user=owner,
        status=OrganizationMembership.Status.ACTIVE,
    ).select_related("organization")
    membership = memberships.filter(is_default=True).first()
    if membership is None:
        first_two = list(memberships[:2])
        membership = first_two[0] if len(first_two) == 1 else None
    return membership.organization if membership is not None else None


def generated_documents_for_owner(
    *,
    owner,
    organization=None,
) -> QuerySet[GeneratedDocument]:
    queryset = GeneratedDocument.objects.filter(owner=owner).select_related(
        "organization",
        "patient",
        "professional",
        "template",
    )
    return queryset.filter(organization=organization) if organization else queryset


def generated_documents_for_user(*, user, organization) -> QuerySet[GeneratedDocument]:
    membership = OrganizationMembership.objects.filter(
        organization=organization,
        user=user,
        status=OrganizationMembership.Status.ACTIVE,
    ).first()
    # As imagens das assinaturas são grandes e criptografadas; só o PDF precisa delas.
    requests = Prefetch("signature_requests", queryset=DocumentSignatureRequest.objects.defer("signature_image"))
    queryset = (
        GeneratedDocument.objects.filter(organization=organization)
        .select_related("patient", "professional", "template", "owner")
        .prefetch_related(requests)
        .defer("professional_signature")
    )
    if not has_capability(membership, "documents.view_issued"):
        return queryset.none()
    scope = scope_for(membership, "documents")
    if scope == OWN:
        return queryset.filter(professional=user)
    return queryset if scope == ALL else queryset.none()


def find_by_idempotency_key(
    *,
    idempotency_key: str,
    organization=None,
    owner=None,
) -> GeneratedDocument | None:
    organization = organization or (_owner_organization(owner) if owner is not None else None)
    if organization is None:
        return None
    return GeneratedDocument.objects.filter(
        organization=organization,
        idempotency_key=idempotency_key,
    ).first()


def with_delivery(queryset: QuerySet[GeneratedDocument]) -> QuerySet[GeneratedDocument]:
    """Anota quando o link do paciente saiu por último, até quando ele vale e quando o PDF foi baixado."""

    from django.db.models import OuterRef, Q, Subquery

    from apps.communications.models import PublicCommunicationActionToken

    tokens = PublicCommunicationActionToken.objects.filter(
        document=OuterRef("pk"),
        purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS,
    )
    # O portal cria um link na hora em que o próprio paciente abre o documento: não é
    # um envio da clínica. Conta só para "baixado".
    sent = tokens.filter(~Q(metadata__has_key="source") | ~Q(metadata__source="patient_portal"))
    latest = sent.order_by("-created_at")
    return queryset.annotate(
        shared_at=Subquery(latest.values("created_at")[:1]),
        link_expires_at=Subquery(latest.values("expires_at")[:1]),
        downloaded_at=Subquery(
            tokens.filter(used_at__isnull=False).order_by("-used_at").values("used_at")[:1]
        ),
    )
