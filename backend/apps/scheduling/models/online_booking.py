"""Agendamento online: a grade que cada terapeuta abre ao público e os pedidos recebidos.

O pedido fica separado de ``Appointment`` até ser confirmado: assim, agenda,
financeiro, lembretes e relatórios só enxergam sessões de verdade.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.core.fields import EncryptedTextField

from .appointments import Appointment


class OnlineBookingProfile(models.Model):
    """Configuração do agendamento online de um terapeuta dentro de uma organização."""

    class ConfirmationMode(models.TextChoices):
        MANUAL = "manual", "Eu aprovo cada pedido"
        AUTOMATIC = "automatic", "Confirmar sozinho"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="online_booking_profiles"
    )
    therapist = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="online_booking_profiles"
    )
    # Identificador público do terapeuta na página (não expõe o id interno).
    public_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    is_enabled = models.BooleanField(default=False)
    # A gestão pode tirar o profissional da página sem mexer na agenda dele.
    is_listed = models.BooleanField(default=True)
    confirmation_mode = models.CharField(
        max_length=10, choices=ConfirmationMode.choices, default=ConfirmationMode.MANUAL
    )
    session_minutes = models.PositiveSmallIntegerField(
        default=50, validators=[MinValueValidator(15), MaxValueValidator(240)]
    )
    # Folga entre um horário oferecido e o seguinte.
    buffer_minutes = models.PositiveSmallIntegerField(default=10, validators=[MaxValueValidator(120)])
    min_notice_hours = models.PositiveSmallIntegerField(default=24, validators=[MaxValueValidator(24 * 30)])
    max_days_ahead = models.PositiveSmallIntegerField(
        default=30, validators=[MinValueValidator(1), MaxValueValidator(180)]
    )
    offer_in_person = models.BooleanField(default=True)
    offer_online = models.BooleanField(default=True)
    intro = models.CharField(max_length=400, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "therapist"], name="online_booking_profile_uniq"),
        ]

    def __str__(self) -> str:
        return f"Agendamento online · terapeuta {self.therapist_id}"

    @property
    def modalities(self) -> list[str]:
        result: list[str] = []
        if self.offer_in_person:
            result.append(str(Appointment.Modality.IN_PERSON))
        if self.offer_online:
            result.append(str(Appointment.Modality.ONLINE))
        return result

    def clean(self):
        super().clean()
        if not (self.offer_in_person or self.offer_online):
            raise ValidationError({"offer_online": "Ofereça ao menos uma modalidade."})


class OnlineBookingWindow(models.Model):
    """Uma faixa da grade semanal (pode haver várias no mesmo dia)."""

    profile = models.ForeignKey(OnlineBookingProfile, on_delete=models.CASCADE, related_name="windows")
    weekday = models.PositiveSmallIntegerField(validators=[MaxValueValidator(6)])  # 0 = segunda
    start_time = models.TimeField()
    end_time = models.TimeField()

    class Meta:
        ordering = ["weekday", "start_time"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(end_time__gt=models.F("start_time")), name="online_booking_window_range"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.weekday} {self.start_time}-{self.end_time}"


class OnlineBookingRequest(models.Model):
    """Pedido feito pela página pública. Vira ``Appointment`` quando confirmado."""

    class Status(models.TextChoices):
        PENDING = "pending", "Aguardando aprovação"
        CONFIRMED = "confirmed", "Confirmado"
        DECLINED = "declined", "Recusado"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="online_booking_requests"
    )
    profile = models.ForeignKey(
        OnlineBookingProfile, on_delete=models.SET_NULL, null=True, related_name="requests"
    )
    therapist = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="online_booking_requests"
    )
    start_time = models.DateTimeField()
    end_time = models.DateTimeField()
    modality = models.CharField(max_length=20, choices=Appointment.Modality.choices)
    # Dados que a pessoa digitou. Só a equipe vê; nunca voltam pela API pública.
    full_name = models.CharField(max_length=160)
    email = models.EmailField()
    phone = models.CharField(max_length=20)
    message = models.CharField(max_length=300, blank=True)
    cpf = EncryptedTextField(blank=True, default="")
    phone_verified = models.BooleanField(default=False)
    # Só vale para quem ainda não tem ficha: preferência de quem já é paciente não muda pela página.
    whatsapp_reminders = models.BooleanField(default=False)
    policy_accepted_at = models.DateTimeField(null=True, blank=True)
    # Preenchido quando o e-mail ou telefone bate com um paciente da organização.
    patient = models.ForeignKey(
        "patients.Patient", on_delete=models.SET_NULL, null=True, blank=True, related_name="online_booking_requests"
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    appointment = models.ForeignKey(
        Appointment, on_delete=models.SET_NULL, null=True, blank=True, related_name="online_booking_requests"
    )
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    decided_at = models.DateTimeField(null=True, blank=True)
    decline_reason = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["start_time"]
        indexes = [
            models.Index(fields=["therapist", "status", "start_time"], name="online_booking_req_idx"),
            models.Index(fields=["organization", "status"], name="online_booking_req_org_idx"),
        ]

    def __str__(self) -> str:
        return f"Pedido online {self.pk} · {self.status}"


class OnlineBookingInterest(models.Model):
    """Quem não achou horário e pediu aviso. Recebe um e-mail quando abrir vaga, uma vez só."""

    class Status(models.TextChoices):
        WAITING = "waiting", "Aguardando vaga"
        NOTIFIED = "notified", "Avisado"
        REMOVED = "removed", "Removido"

    class Period(models.TextChoices):
        ANY = "any", "Qualquer horário"
        MORNING = "morning", "Manhã"
        AFTERNOON = "afternoon", "Tarde"
        EVENING = "evening", "Noite"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="online_booking_interests"
    )
    therapist = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="online_booking_interests"
    )
    full_name = models.CharField(max_length=160)
    email = models.EmailField()
    phone = models.CharField(max_length=20, blank=True)
    period = models.CharField(max_length=12, choices=Period.choices, default=Period.ANY)
    # Vazio: presencial ou online.
    modality = models.CharField(max_length=20, choices=Appointment.Modality.choices, blank=True, default="")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.WAITING, db_index=True)
    notified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["created_at"]
        indexes = [models.Index(fields=["organization", "therapist", "status"], name="online_booking_interest_idx")]

    def __str__(self) -> str:
        return f"Aviso de vaga {self.pk} · {self.status}"
