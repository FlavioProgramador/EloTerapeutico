"""Lista de espera: quem quer um horário e as vagas oferecidas a cada pessoa."""

from __future__ import annotations

from django.conf import settings
from django.db import models

from .appointments import Appointment


class WaitlistEntry(models.Model):
    class Status(models.TextChoices):
        WAITING = "waiting", "Aguardando"
        SCHEDULED = "scheduled", "Encaixado"
        REMOVED = "removed", "Removido"

    class Period(models.TextChoices):
        ANY = "any", "Qualquer horário"
        MORNING = "morning", "Manhã"
        AFTERNOON = "afternoon", "Tarde"
        EVENING = "evening", "Noite"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="waitlist_entries"
    )
    patient = models.ForeignKey("patients.Patient", on_delete=models.CASCADE, related_name="waitlist_entries")
    # Vazio: serve qualquer profissional da equipe.
    therapist = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="waitlist_entries",
    )
    # Dias da semana aceitos (0 = segunda ... 6 = domingo). Vazio: qualquer dia.
    weekdays = models.JSONField(default=list, blank=True)
    period = models.CharField(max_length=12, choices=Period.choices, default=Period.ANY)
    # Vazio: presencial ou online.
    modality = models.CharField(max_length=16, choices=Appointment.Modality.choices, blank=True, default="")
    notes = models.CharField(max_length=300, blank=True, default="")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.WAITING, db_index=True)
    appointment = models.ForeignKey(
        Appointment, null=True, blank=True, on_delete=models.SET_NULL, related_name="waitlist_entries"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Pessoa na lista de espera"
        verbose_name_plural = "Lista de espera"
        ordering = ["created_at"]
        indexes = [models.Index(fields=["organization", "status"], name="waitlist_org_status_idx")]

    def __str__(self) -> str:
        return f"Lista de espera #{self.pk}"


class WaitlistOffer(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Aguardando resposta"
        ACCEPTED = "accepted", "Aceita"
        DECLINED = "declined", "Recusada"
        TAKEN = "taken", "Preenchida por outra pessoa"
        CANCELLED = "cancelled", "Cancelada"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="waitlist_offers"
    )
    entry = models.ForeignKey(WaitlistEntry, on_delete=models.CASCADE, related_name="offers")
    therapist = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    start_time = models.DateTimeField()
    end_time = models.DateTimeField()
    modality = models.CharField(max_length=16, choices=Appointment.Modality.choices)
    session_value = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    responded_at = models.DateTimeField(null=True, blank=True)
    appointment = models.ForeignKey(
        Appointment, null=True, blank=True, on_delete=models.SET_NULL, related_name="waitlist_offers"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Vaga oferecida"
        verbose_name_plural = "Vagas oferecidas"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["therapist", "start_time", "status"], name="waitlist_offer_slot_idx")]

    def __str__(self) -> str:
        return f"Vaga oferecida #{self.pk}"
