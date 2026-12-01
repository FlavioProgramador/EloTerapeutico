"""Cadastros da agenda: tipos de atendimento e convênios com valores."""

from __future__ import annotations

from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models


class ServiceType(models.Model):
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="service_types"
    )
    name = models.CharField(max_length=80)
    # Código histórico gravado na sessão; relatórios e filtros continuam usando-o.
    kind = models.CharField(max_length=30, default="other")
    duration_minutes = models.PositiveSmallIntegerField(
        default=50, validators=[MinValueValidator(15), MaxValueValidator(240)]
    )
    default_value = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(Decimal("0"))]
    )
    # Padrão do código: recebe as sessões criadas só com o código.
    is_system = models.BooleanField(default=False, editable=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Tipo de atendimento"
        verbose_name_plural = "Tipos de atendimento"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "name"], name="service_type_org_name_uniq"),
        ]

    def __str__(self) -> str:
        return self.name


class HealthInsurance(models.Model):
    """Convênio aceito. O paciente guarda o nome; renomear aqui atualiza os pacientes."""

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="health_insurances"
    )
    name = models.CharField(max_length=120)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Convênio"
        verbose_name_plural = "Convênios"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "name"], name="insurance_org_name_uniq"),
        ]

    def __str__(self) -> str:
        return self.name


class InsurancePrice(models.Model):
    insurance = models.ForeignKey(HealthInsurance, on_delete=models.CASCADE, related_name="prices")
    service_type = models.ForeignKey(ServiceType, on_delete=models.CASCADE, related_name="insurance_prices")
    amount = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])

    class Meta:
        verbose_name = "Valor por convênio"
        verbose_name_plural = "Valores por convênio"
        constraints = [
            models.UniqueConstraint(fields=["insurance", "service_type"], name="insurance_price_uniq"),
        ]

    def __str__(self) -> str:
        return f"{self.insurance} · {self.service_type}"
