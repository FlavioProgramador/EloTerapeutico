"""Modelos do link de cadastro enviado ao paciente.

O token público nunca é gravado: guardamos só o SHA-256 dele. O que o paciente
envia fica numa submissão criptografada, pendente de revisão do terapeuta,
até ser aplicado ao cadastro ou descartado.
"""

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.fields import EncryptedTextField

from .patient import Patient


class PatientRegistrationInvite(models.Model):
    """Convite temporário e de uso único para o paciente completar o cadastro."""

    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.PROTECT,
        related_name="patient_registration_invites",
        null=True,
        blank=True,
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.PROTECT,
        related_name="registration_invites",
    )
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="patient_registration_invites_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["expires_at", "used_at"], name="patient_invite_validity_idx")]

    @property
    def is_valid(self) -> bool:
        return self.used_at is None and self.revoked_at is None and self.expires_at > timezone.now()

    def __str__(self) -> str:
        return f"Convite de cadastro #{self.pk}"


class PatientRegistrationSubmission(models.Model):
    """Dados enviados pelo paciente pelo link público, aguardando revisão."""

    class Status(models.TextChoices):
        PENDING = "pending", "Aguardando revisão"
        APPLIED = "applied", "Aplicado ao cadastro"
        DISCARDED = "discarded", "Descartado"

    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.PROTECT,
        related_name="patient_registration_submissions",
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.PROTECT,
        related_name="registration_submissions",
    )
    invite = models.OneToOneField(
        PatientRegistrationInvite,
        on_delete=models.PROTECT,
        related_name="submission",
    )
    payload = EncryptedTextField(verbose_name="Dados enviados (criptografados)")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.PENDING)
    consent_version = models.CharField(max_length=40)
    consent_accepted_at = models.DateTimeField()
    consent_ip = models.GenericIPAddressField(null=True, blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="patient_registration_reviews",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-submitted_at"]
        indexes = [
            models.Index(fields=["organization", "status"], name="patient_regsub_org_status_idx"),
            models.Index(fields=["patient", "status"], name="patient_regsub_patient_idx"),
        ]

    def __str__(self) -> str:
        return f"Cadastro enviado pelo paciente #{self.pk}"
