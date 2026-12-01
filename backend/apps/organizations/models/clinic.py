"""Dados da clínica e feriados, compartilhados por toda a organização."""

from __future__ import annotations

import datetime

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import F, Q

from apps.core.fields import EncryptedTextField


class ClinicProfile(models.Model):
    class TaxRegime(models.TextChoices):
        INDIVIDUAL = "individual", "Pessoa física (autônomo)"
        MEI = "mei", "MEI"
        SIMPLES = "simples", "Simples Nacional"
        PRESUMED = "presumed", "Lucro presumido"
        REAL = "real", "Lucro real"

    class PixKeyType(models.TextChoices):
        CPF = "cpf", "CPF"
        CNPJ = "cnpj", "CNPJ"
        EMAIL = "email", "E-mail"
        PHONE = "phone", "Telefone"
        RANDOM = "random", "Chave aleatória"

    class BankAccountType(models.TextChoices):
        CHECKING = "checking", "Corrente"
        SAVINGS = "savings", "Poupança"
        PAYMENT = "payment", "Pagamento"

    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.CASCADE, related_name="clinic_profile"
    )
    address = models.JSONField(default=dict, blank=True)
    logo = models.ImageField(upload_to="practice-logos/", null=True, blank=True)

    tax_regime = models.CharField(max_length=12, choices=TaxRegime.choices, blank=True)
    municipal_registration = models.CharField(max_length=30, blank=True)
    state_registration = models.CharField(max_length=30, blank=True)
    cnae = models.CharField(max_length=7, blank=True)
    ibge_city_code = models.CharField(max_length=7, blank=True)

    # Lista de {"weekday", "start", "end"}; dia ausente significa fechado.
    opening_hours = models.JSONField(default=list, blank=True)

    grid_minutes = models.PositiveSmallIntegerField(default=30)
    day_start = models.TimeField(default=datetime.time(7, 0))
    day_end = models.TimeField(default=datetime.time(21, 0))
    alert_conflicts = models.BooleanField(default=True)

    # "Configure sua clínica": o cartão da visão geral, dispensado para toda a gestão.
    setup_dismissed_at = models.DateTimeField(null=True, blank=True)
    does_not_issue_invoices = models.BooleanField(default=False)

    # Sensíveis: criptografados e nunca registrados em logs ou auditoria.
    pix_key_type = models.CharField(max_length=10, choices=PixKeyType.choices, blank=True)
    pix_key = EncryptedTextField(blank=True)
    bank_code = models.CharField(max_length=3, blank=True)
    bank_name = models.CharField(max_length=80, blank=True)
    bank_agency = EncryptedTextField(blank=True)
    bank_account = EncryptedTextField(blank=True)
    bank_account_type = models.CharField(max_length=10, choices=BankAccountType.choices, blank=True)
    account_holder_name = models.CharField(max_length=160, blank=True)
    account_holder_document = EncryptedTextField(blank=True)
    payment_instructions = models.TextField(blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Dados da clínica"
        verbose_name_plural = "Dados das clínicas"
        constraints = [
            models.CheckConstraint(condition=Q(day_end__gt=F("day_start")), name="clinic_day_end_after_start"),
            models.CheckConstraint(
                condition=Q(grid_minutes__in=[10, 15, 20, 30, 60]), name="clinic_grid_minutes_valid"
            ),
        ]

    def __str__(self) -> str:
        return f"Clínica {self.organization_id}"


class ClinicHoliday(models.Model):
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="clinic_holidays"
    )
    name = models.CharField(max_length=80)
    date = models.DateField()
    repeats_yearly = models.BooleanField(default=False)
    alert_on_booking = models.BooleanField(default=True)
    # Fechado: não aparece na agenda online nem nos horários sugeridos.
    is_closed = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Feriado da clínica"
        verbose_name_plural = "Feriados da clínica"
        ordering = ["date", "name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "date", "name"], name="clinic_holiday_unique"),
        ]

    def clean(self) -> None:
        super().clean()
        if self.repeats_yearly and self.date and (self.date.month, self.date.day) == (2, 29):
            raise ValidationError({"date": "29 de fevereiro não existe todo ano. Cadastre sem repetição."})

    def matches(self, day: datetime.date) -> bool:
        if self.repeats_yearly:
            return (self.date.month, self.date.day) == (day.month, day.day)
        return self.date == day

    def __str__(self) -> str:
        return f"{self.name} ({self.date})"
