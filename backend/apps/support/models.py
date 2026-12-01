"""Ideias e votos: públicos para quem usa o Elo, sem autor nem clínica."""

from __future__ import annotations

from django.conf import settings
from django.db import models


class Idea(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Em revisão"
        RECEIVED = "received", "Recebida"
        PLANNED = "planned", "Planejada"
        DEVELOPING = "developing", "Em desenvolvimento"
        DONE = "done", "Entregue"
        DECLINED = "declined", "Não seguirá"
        # Fora do ar: repetida, com dado pessoal ou fora do assunto.
        REJECTED = "rejected", "Não publicada"

    class Area(models.TextChoices):
        AGENDA = "agenda", "Agenda"
        PATIENTS = "patients", "Pacientes"
        RECORDS = "records", "Prontuário"
        FINANCES = "finances", "Financeiro"
        DOCUMENTS = "documents", "Documentos e formulários"
        MESSAGES = "messages", "Mensagens"
        INTEGRATIONS = "integrations", "Integrações"
        OTHER = "other", "Outro"

    OPEN = (Status.RECEIVED, Status.PLANNED, Status.DEVELOPING)
    PUBLIC = (*OPEN, Status.DONE, Status.DECLINED)

    title = models.CharField(max_length=100)
    body = models.TextField(max_length=1000)
    area = models.CharField(max_length=14, choices=Area.choices)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    reply = models.TextField(max_length=600, blank=True, verbose_name="Resposta do Elo (pública)")
    # Só para a moderação e para a pessoa ver o que enviou. Nunca sai na API.
    author = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="ideas")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Ideia"
        verbose_name_plural = "Ideias"
        ordering = ["-created_at", "-pk"]

    def __str__(self) -> str:
        return f"Ideia {self.pk}"


class IdeaVote(models.Model):
    idea = models.ForeignKey(Idea, on_delete=models.CASCADE, related_name="votes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="idea_votes")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Voto"
        verbose_name_plural = "Votos"
        constraints = [models.UniqueConstraint(fields=["idea", "user"], name="support_one_vote_per_user")]

    def __str__(self) -> str:
        return f"Voto {self.pk}"
