"""Pedido de assinatura eletrônica e a prova de quem assinou."""

from __future__ import annotations

from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.fields import EncryptedTextField

from .generated import GeneratedDocument
from .paths import signed_document_path


class DocumentSignatureRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Aguardando assinatura"
        SIGNED = "signed", "Assinado"
        DECLINED = "declined", "Recusado"
        CANCELED = "canceled", "Cancelado"

    class Method(models.TextChoices):
        DRAWN = "drawn", "Desenhada na tela"
        TYPED = "typed", "Nome digitado, em letra cursiva"

    class SignerRole(models.TextChoices):
        PATIENT = "patient", "Paciente"
        GUARDIAN = "guardian", "Responsável legal"

    public_id = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.PROTECT, related_name="document_signature_requests"
    )
    document = models.ForeignKey(GeneratedDocument, on_delete=models.PROTECT, related_name="signature_requests")
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="document_signature_requests"
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    # Quem deve assinar, como estava no cadastro na hora do pedido.
    signer_role = models.CharField(max_length=12, choices=SignerRole.choices)
    signer_name = EncryptedTextField()
    signer_email = EncryptedTextField()
    document_hash = models.CharField(max_length=64)
    expires_at = models.DateTimeField()

    code_hash = models.CharField(max_length=64, blank=True, default="")
    code_sent_at = models.DateTimeField(null=True, blank=True)
    code_expires_at = models.DateTimeField(null=True, blank=True)
    code_attempts = models.PositiveSmallIntegerField(default=0)
    codes_sent = models.PositiveSmallIntegerField(default=0)

    # A prova: preenchida uma vez, ao assinar.
    viewed_at = models.DateTimeField(null=True, blank=True)
    signed_at = models.DateTimeField(null=True, blank=True)
    signed_name = EncryptedTextField(blank=True, default="")
    signed_cpf = EncryptedTextField(blank=True, default="")
    # Só a aparência no PDF; a prova são os demais campos.
    signature_method = models.CharField(max_length=8, choices=Method.choices, blank=True, default="")
    signature_image = EncryptedTextField(blank=True, default="")
    signed_ip = models.GenericIPAddressField(null=True, blank=True)
    signed_user_agent = models.CharField(max_length=255, blank=True, default="")
    consent_version = models.CharField(max_length=40, blank=True, default="")
    signed_pdf = models.FileField(upload_to=signed_document_path, blank=True)
    signed_pdf_hash = models.CharField(max_length=64, blank=True, default="")

    declined_at = models.DateTimeField(null=True, blank=True)
    decline_reason = EncryptedTextField(blank=True, default="")
    canceled_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        verbose_name = "Pedido de assinatura"
        verbose_name_plural = "Pedidos de assinatura"
        constraints = [
            models.UniqueConstraint(
                fields=["document"],
                condition=Q(status__in=["pending", "signed"]),
                name="doc_signature_one_active",
            ),
        ]
        indexes = [models.Index(fields=["organization", "status"], name="doc_signature_org_status_idx")]

    def __str__(self) -> str:
        return f"Assinatura do documento #{self.document_id} ({self.status})"

    @property
    def state(self) -> str:
        """Situação para as telas: o pedido pendente fora do prazo aparece como vencido."""

        if self.status == self.Status.PENDING and self.expires_at <= timezone.now():
            return "expired"
        return self.status
