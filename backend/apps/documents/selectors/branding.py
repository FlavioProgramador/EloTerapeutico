"""Leituras da identidade visual dos documentos."""

from __future__ import annotations

from apps.documents.models import DocumentBranding


def branding_for(organization) -> DocumentBranding:
    """A salva ou uma em memória (não grava nada)."""

    return DocumentBranding.objects.filter(organization=organization).first() or DocumentBranding(
        organization=organization
    )


def active_branding(organization) -> DocumentBranding | None:
    return DocumentBranding.objects.filter(organization=organization, is_active=True).first()
