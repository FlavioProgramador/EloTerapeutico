"""Nota fiscal e Receita Saúde: o Elo organiza e guarda; quem emite é o portal oficial."""

from __future__ import annotations

import uuid
from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models
from django.db.models import Q


def invoice_file_path(instance: FiscalDocument, filename: str) -> str:
    return f"invoices/{instance.organization_id}/{uuid.uuid4().hex}.pdf"


class FiscalSettings(models.Model):
    """Dados do serviço usados na nota. Sem certificado e sem senha."""

    class ServiceItem(models.TextChoices):
        MEDICINE = "4.01", "4.01 · Medicina e biomedicina"
        NURSING = "4.06", "4.06 · Enfermagem e serviços auxiliares"
        THERAPY = "4.08", "4.08 · Terapia ocupacional, fisioterapia e fonoaudiologia"
        OTHER_THERAPIES = "4.09", "4.09 · Terapias para tratamento físico, orgânico e mental"
        NUTRITION = "4.10", "4.10 · Nutrição"
        DENTISTRY = "4.12", "4.12 · Odontologia"
        PSYCHOANALYSIS = "4.15", "4.15 · Psicanálise"
        PSYCHOLOGY = "4.16", "4.16 · Psicologia"

    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.CASCADE, related_name="fiscal_settings"
    )
    enabled = models.BooleanField(default=False)
    service_item = models.CharField(max_length=5, choices=ServiceItem.choices, blank=True)
    national_code = models.CharField(
        max_length=6, blank=True, validators=[RegexValidator(r"^[0-9]{6}$", "O código nacional tem 6 dígitos.")]
    )
    municipal_code = models.CharField(max_length=20, blank=True)
    iss_rate = models.DecimalField(
        max_digits=4,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0")), MaxValueValidator(Decimal("5"))],
    )
    description = models.CharField(max_length=300, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Configuração de nota fiscal"
        verbose_name_plural = "Configurações de nota fiscal"

    def __str__(self) -> str:
        return f"Nota fiscal da organização {self.organization_id}"


class ReceitaSaudeSettings(models.Model):
    """Preferência de cada profissional, que emite como pessoa física."""

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="receita_saude_settings"
    )
    therapist = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="receita_saude_settings"
    )
    enabled = models.BooleanField(default=True)
    occupation = models.CharField(max_length=3, default="255")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Configuração do Receita Saúde"
        verbose_name_plural = "Configurações do Receita Saúde"
        constraints = [
            models.UniqueConstraint(fields=["organization", "therapist"], name="receita_saude_org_therapist_uniq")
        ]

    def __str__(self) -> str:
        return f"Receita Saúde do profissional {self.therapist_id}"


class FiscalDocument(models.Model):
    """O documento fiscal de uma cobrança: nota ou recibo do Receita Saúde, nunca os dois."""

    class Kind(models.TextChoices):
        INVOICE = "nfse", "NFS-e"
        RECEITA_SAUDE = "receita_saude", "Receita Saúde"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="fiscal_documents"
    )
    # Um para um: o banco garante um documento só por cobrança.
    transaction = models.OneToOneField(
        "financeiro.FinancialTransaction", on_delete=models.CASCADE, related_name="fiscal_document"
    )
    kind = models.CharField(max_length=14, choices=Kind.choices)
    number = models.CharField(max_length=50, blank=True)
    issued_on = models.DateField()
    # Valor no momento do registro: se a cobrança mudar depois, a tela avisa.
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    link = models.URLField(max_length=500, blank=True)
    file = models.FileField(upload_to=invoice_file_path, null=True, blank=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Documento fiscal"
        verbose_name_plural = "Documentos fiscais"
        constraints = [
            models.CheckConstraint(
                condition=Q(kind="receita_saude", number="") | (Q(kind="nfse") & ~Q(number="")),
                name="fiscal_document_number_by_kind",
            ),
        ]

    def __str__(self) -> str:
        return f"Documento fiscal {self.pk}"
