"""Identidade visual dos documentos da clínica."""

from django.db import models


class DocumentBranding(models.Model):
    """Sem registro, os documentos saem no layout padrão."""

    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.CASCADE, related_name="document_branding"
    )
    # Sempre validado por ``services.branding.clean_config`` antes de gravar.
    config = models.JSONField(default=dict, blank=True)
    # Logo só dos documentos; vazia, usa a da clínica.
    logo = models.ImageField(upload_to="document-logos/", null=True, blank=True)
    # Falso: guarda a logo enviada, mas o layout continua o padrão até salvar.
    is_active = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Identidade dos documentos"
        verbose_name_plural = "Identidades dos documentos"

    def __str__(self) -> str:
        return f"Identidade dos documentos {self.organization_id}"
