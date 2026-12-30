"""Assinatura que o profissional cadastrou para usar nos próprios documentos."""

from django.conf import settings
from django.db import models

from apps.core.fields import EncryptedTextField


class ProfessionalSignature(models.Model):
    """Uma por pessoa em cada clínica. É aparência: não prova quem assinou."""

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="professional_signatures"
    )
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="professional_signatures")
    # PNG em base64, sempre desenhado ou refeito por ``services.signature_ink``.
    image = EncryptedTextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Assinatura do profissional"
        verbose_name_plural = "Assinaturas dos profissionais"
        constraints = [
            models.UniqueConstraint(fields=["organization", "user"], name="doc_professional_signature_unique")
        ]

    def __str__(self) -> str:
        return f"Assinatura do usuário #{self.user_id} na organização {self.organization_id}"
