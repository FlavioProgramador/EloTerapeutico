"""Como a clínica usa o WhatsApp. Os textos e os gatilhos ficam nas automações."""

from django.db import models


class WhatsAppSettings(models.Model):
    class Mode(models.TextChoices):
        MANUAL = "whatsapp_manual", "Eu envio pelo meu WhatsApp"
        API = "whatsapp", "Número conectado à API"

    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.CASCADE, related_name="whatsapp_settings"
    )
    mode = models.CharField(max_length=20, choices=Mode.choices, default=Mode.MANUAL)
    # Nome do modelo aprovado na Meta, por tipo de mensagem.
    meta_templates = models.JSONField(default=dict, blank=True)
    offer_cancel_notice = models.BooleanField(default=False)
    clinic_alert = models.BooleanField(default=False)
    clinic_phone = models.CharField(max_length=20, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "WhatsApp da clínica"
        verbose_name_plural = "WhatsApp das clínicas"

    def __str__(self) -> str:
        return f"WhatsApp da organização {self.organization_id}"
