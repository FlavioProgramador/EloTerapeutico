"""Acesso do paciente ao portal: link mágico por e-mail e a sessão aberta por ele.

Só o hash do token fica no banco. O link vale minutos e é de uso único; a
sessão expira sozinha e pode ser encerrada pelo paciente.
"""

from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from django.db import models
from django.utils import timezone


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


class PatientPortalAccess(models.Model):
    class Kind(models.TextChoices):
        LINK = "link", "Link de entrada"
        SESSION = "session", "Sessão"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="patient_portal_accesses"
    )
    patient = models.ForeignKey("patients.Patient", on_delete=models.CASCADE, related_name="portal_accesses")
    kind = models.CharField(max_length=8, choices=Kind.choices)
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["patient", "kind", "expires_at"], name="portal_access_patient_idx")]

    def __str__(self) -> str:
        return f"Portal {self.kind} · paciente {self.patient_id}"

    @classmethod
    def issue(cls, *, patient, kind: str, ttl: timedelta) -> tuple[PatientPortalAccess, str]:
        raw = secrets.token_urlsafe(32)
        access = cls.objects.create(
            organization=patient.organization,
            patient=patient,
            kind=kind,
            token_hash=hash_token(raw),
            expires_at=timezone.now() + ttl,
        )
        return access, raw

    @classmethod
    def active(cls, raw: str, *, kind: str):
        if not raw or len(raw) > 128:
            return None
        return (
            cls.objects.select_related("patient", "patient__therapist", "organization")
            .filter(
                token_hash=hash_token(raw),
                kind=kind,
                revoked_at__isnull=True,
                expires_at__gt=timezone.now(),
            )
            .first()
        )
