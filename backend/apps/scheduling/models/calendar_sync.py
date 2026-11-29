"""Sincronização da agenda com calendários externos por links iCal.

- Ida: um link secreto (feed .ics) por terapeuta, que o Google Agenda ou o
  Outlook assinam. Só o hash fica pesquisável; o token em si é guardado
  criptografado para a tela mostrar o link de novo.
- Volta: o endereço secreto iCal da agenda pessoal do terapeuta. O Elo lê só
  os horários ocupados e os grava como bloqueios (sem títulos).
"""

from __future__ import annotations

import hashlib
import secrets

from django.conf import settings
from django.db import models

from apps.core.fields import EncryptedTextField


def hash_feed_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


class CalendarSync(models.Model):
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="calendar_syncs"
    )
    therapist = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="calendar_syncs")
    feed_enabled = models.BooleanField(default=False)
    feed_token = EncryptedTextField(blank=True, default="")
    feed_token_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    feed_last_access_at = models.DateTimeField(null=True, blank=True)
    import_url = EncryptedTextField(blank=True, default="")
    import_host = models.CharField(max_length=120, blank=True, default="")
    import_enabled = models.BooleanField(default=False)
    last_import_at = models.DateTimeField(null=True, blank=True)
    last_import_ok = models.BooleanField(default=False)
    last_import_error = models.CharField(max_length=200, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "therapist"], name="calendar_sync_uniq"),
        ]

    def __str__(self) -> str:
        return f"Calendários · terapeuta {self.therapist_id}"

    def rotate_feed_token(self) -> str:
        raw = secrets.token_urlsafe(32)
        self.feed_token = raw
        self.feed_token_hash = hash_feed_token(raw)
        return raw
