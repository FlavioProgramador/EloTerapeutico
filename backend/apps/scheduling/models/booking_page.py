"""Página pública de agendamento da clínica e verificação do telefone."""

from __future__ import annotations

from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models

color_validator = RegexValidator(r"^#[0-9A-Fa-f]{6}$", "Use uma cor no formato #RRGGBB.")
slug_validator = RegexValidator(
    r"^[a-z0-9]+(?:-[a-z0-9]+)*$", "Use só letras minúsculas, números e hífen, por exemplo minha-clinica."
)


class ClinicBookingPage(models.Model):
    """Sem registro, a página continua como sempre foi: cada profissional abre a própria agenda."""

    class Confirmation(models.TextChoices):
        PROFESSIONAL = "professional", "Cada profissional decide"
        MANUAL = "manual", "Sempre revisar"
        AUTOMATIC = "automatic", "Confirmar sozinho"

    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.CASCADE, related_name="booking_page"
    )
    is_enabled = models.BooleanField(default=True)
    # Endereço próprio; o endereço original da organização continua valendo.
    slug = models.CharField(max_length=60, unique=True, null=True, blank=True, validators=[slug_validator])
    confirmation = models.CharField(max_length=14, choices=Confirmation.choices, default=Confirmation.PROFESSIONAL)
    require_verification = models.BooleanField(default=False)
    require_cpf = models.BooleanField(default=False)
    # Limites da clínica: apertam a regra do profissional, nunca afrouxam.
    min_notice_hours = models.PositiveSmallIntegerField(null=True, blank=True, validators=[MaxValueValidator(24 * 30)])
    max_days_ahead = models.PositiveSmallIntegerField(
        null=True, blank=True, validators=[MinValueValidator(1), MaxValueValidator(180)]
    )
    logo = models.ImageField(upload_to="booking-pages/", null=True, blank=True)
    banner = models.ImageField(upload_to="booking-pages/", null=True, blank=True)
    primary_color = models.CharField(max_length=7, blank=True, validators=[color_validator])
    secondary_color = models.CharField(max_length=7, blank=True, validators=[color_validator])
    welcome = models.CharField(max_length=300, blank=True)
    description = models.TextField(max_length=1500, blank=True)
    policy = models.TextField(max_length=3000, blank=True)
    # Endereço e telefone da clínica na página: quem atende sozinho costuma usar os pessoais.
    show_contact = models.BooleanField(default=False)
    show_price = models.BooleanField(default=False)
    # Lista de {"question", "answer"}; a validação fica no serviço.
    faq = models.JSONField(default=list, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Página de agendamento"
        verbose_name_plural = "Páginas de agendamento"

    def __str__(self) -> str:
        return f"Página de agendamento {self.organization_id}"


class BookingVerification(models.Model):
    """Código enviado por WhatsApp. Guarda só resumos: nem o telefone nem o código ficam legíveis."""

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="booking_verifications"
    )
    phone_hash = models.CharField(max_length=64)
    code_hash = models.CharField(max_length=64)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Código de agendamento"
        verbose_name_plural = "Códigos de agendamento"
        indexes = [models.Index(fields=["organization", "phone_hash", "created_at"], name="booking_code_phone_idx")]

    def __str__(self) -> str:
        return f"Código {self.pk}"



class BookingPageVisit(models.Model):
    """Visitas por dia à página pública.

    O visitante é um resumo de IP e navegador misturado com a data: não dá para
    saber quem é nem seguir a mesma pessoa de um dia para o outro.
    """

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="booking_page_visits"
    )
    day = models.DateField()
    visitor = models.CharField(max_length=64)
    count = models.PositiveIntegerField(default=1)

    class Meta:
        verbose_name = "Visita à página de agendamento"
        verbose_name_plural = "Visitas à página de agendamento"
        constraints = [
            models.UniqueConstraint(fields=["organization", "day", "visitor"], name="booking_visit_uniq"),
        ]
        indexes = [models.Index(fields=["organization", "day"], name="booking_visit_day_idx")]

    def __str__(self) -> str:
        return f"Visitas {self.organization_id} {self.day}"
