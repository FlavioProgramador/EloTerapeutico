"""Histórico de conversas da Lia.

Título e mensagens ficam criptografados (o mesmo campo do prontuário). Nomes de
pacientes nunca são gravados nas respostas: a Lia trabalha com marcadores como
``[P1]`` e ``patient_refs`` liga cada marcador ao paciente; o nome só aparece na
tela de quem tem acesso a ele.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models

from apps.core.fields.encrypted import EncryptedTextField


class AssistantConversation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="assistant_conversations",
    )
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="assistant_conversations",
    )
    title = EncryptedTextField(blank=True, default="")
    task = models.CharField(max_length=32, default="livre")
    # {"P1": 42}: marcador → id do paciente, estável dentro da conversa.
    patient_refs = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]
        indexes = [
            models.Index(fields=["owner", "organization", "-updated_at"], name="assist_conv_owner_idx"),
        ]

    def __str__(self) -> str:  # pragma: no cover - sem dados sensíveis no admin
        return f"Conversa {self.pk}"


class AssistantMessage(models.Model):
    class Role(models.TextChoices):
        USER = "user", "Terapeuta"
        ASSISTANT = "assistant", "Lia"

    conversation = models.ForeignKey(
        AssistantConversation,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    role = models.CharField(max_length=12, choices=Role.choices)
    # Texto já sem CPF/telefone/e-mail e com pacientes como [P1].
    content = EncryptedTextField()
    # Propostas de ação da Lia (JSON criptografado): resumo, dados para a rota
    # da tela e situação (proposed, done, dismissed). Nada é executado aqui.
    actions_data = EncryptedTextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
