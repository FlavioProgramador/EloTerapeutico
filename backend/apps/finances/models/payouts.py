"""Repasses aos profissionais: regras, fechamentos e geração automática."""

from __future__ import annotations

from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q


class PayoutKind(models.TextChoices):
    PERCENT = "percent", "Percentual"
    FIXED = "fixed", "Valor fixo"


class PayoutRule(models.Model):
    """Quanto o profissional recebe por sessão realizada.

    No máximo um alvo (paciente, convênio ou tipo). Sem profissional, a regra
    vale para toda a equipe; sem alvo e sem profissional, é o padrão da clínica.
    """

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="payout_rules"
    )
    therapist = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE, related_name="payout_rules"
    )
    patient = models.ForeignKey(
        "patients.Patient", null=True, blank=True, on_delete=models.CASCADE, related_name="payout_rules"
    )
    insurance = models.ForeignKey(
        "agenda.HealthInsurance", null=True, blank=True, on_delete=models.PROTECT, related_name="payout_rules"
    )
    service_type = models.ForeignKey(
        "agenda.ServiceType", null=True, blank=True, on_delete=models.PROTECT, related_name="payout_rules"
    )
    kind = models.CharField(max_length=8, choices=PayoutKind.choices)
    value = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0"))])
    # Alvo e profissional numa chave só: a unicidade vale também com campos nulos.
    scope_key = models.CharField(max_length=80, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Regra de repasse"
        verbose_name_plural = "Regras de repasse"
        constraints = [
            models.UniqueConstraint(fields=["organization", "scope_key"], name="payout_rule_scope_uniq"),
            models.CheckConstraint(
                condition=Q(patient__isnull=True, insurance__isnull=True)
                | Q(patient__isnull=True, service_type__isnull=True)
                | Q(insurance__isnull=True, service_type__isnull=True),
                name="payout_rule_single_target",
            ),
            models.CheckConstraint(
                condition=Q(kind="fixed", value__gte=0) | Q(kind="percent", value__gte=0, value__lte=100),
                name="payout_rule_value_valid",
            ),
        ]

    def build_scope_key(self) -> str:
        return (
            f"t{self.therapist_id or 0}:p{self.patient_id or 0}:i{self.insurance_id or 0}:s{self.service_type_id or 0}"
        )

    def save(self, *args, **kwargs):
        self.scope_key = self.build_scope_key()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"Regra de repasse {self.pk}"


class PayoutClosing(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Rascunho"
        CONFIRMED = "confirmed", "Confirmado"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.PROTECT, related_name="payout_closings"
    )
    therapist = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="payout_closings")
    # Primeiro dia do mês das sessões.
    month = models.DateField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DRAFT)
    total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    # Excluir a despesa não apaga o fechamento; ele pode ser reaberto.
    expense = models.OneToOneField(
        "financeiro.FinancialTransaction",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="payout_closing",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    confirmed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    confirmed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Fechamento de repasse"
        verbose_name_plural = "Fechamentos de repasse"
        ordering = ["-month", "therapist__full_name", "pk"]
        indexes = [models.Index(fields=["organization", "month"], name="payout_closing_org_month_idx")]
        constraints = [
            # Sessões atrasadas geram outro fechamento, mas só um rascunho por vez.
            models.UniqueConstraint(
                fields=["organization", "therapist", "month"],
                condition=Q(status="draft"),
                name="payout_single_draft",
            ),
            models.CheckConstraint(condition=Q(total__gte=0), name="payout_total_non_negative"),
        ]

    def __str__(self) -> str:
        return f"Fechamento {self.pk}"


class PayoutItem(models.Model):
    """Sessão dentro de um fechamento, com valor e regra congelados."""

    closing = models.ForeignKey(PayoutClosing, on_delete=models.CASCADE, related_name="items")
    # Um para um: a mesma sessão nunca entra em dois fechamentos.
    appointment = models.OneToOneField(
        "agenda.Appointment", null=True, blank=True, on_delete=models.SET_NULL, related_name="payout_item"
    )
    patient = models.ForeignKey("patients.Patient", null=True, on_delete=models.SET_NULL, related_name="+")
    session_at = models.DateTimeField()
    type_label = models.CharField(max_length=80, blank=True)
    base_value = models.DecimalField(max_digits=10, decimal_places=2)
    rule_label = models.CharField(max_length=160)
    kind = models.CharField(max_length=8, choices=PayoutKind.choices)
    rate = models.DecimalField(max_digits=10, decimal_places=2)
    amount = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        verbose_name = "Sessão do fechamento"
        verbose_name_plural = "Sessões do fechamento"
        ordering = ["session_at", "pk"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="payout_item_amount_positive")]

    def __str__(self) -> str:
        return f"Sessão {self.appointment_id} no fechamento {self.closing_id}"


class PayoutSettings(models.Model):
    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.CASCADE, related_name="payout_settings"
    )
    auto_draft = models.BooleanField(default=False)
    draft_day = models.PositiveSmallIntegerField(
        default=1, validators=[MinValueValidator(1), MaxValueValidator(28)]
    )
    # Último mês gerado sozinho: um rascunho descartado não volta no dia seguinte.
    last_auto_month = models.DateField(null=True, blank=True, editable=False)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Configuração de repasse"
        verbose_name_plural = "Configurações de repasse"

    def __str__(self) -> str:
        return f"Repasse da organização {self.organization_id}"
