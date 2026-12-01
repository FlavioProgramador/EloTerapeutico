"""Pedido de encerramento da conta da clínica."""

from __future__ import annotations

from django.conf import settings
from django.db import models
from django.db.models import Q


class OrganizationClosureRequest(models.Model):
    """Não apaga nada: a guarda dos prontuários é legal e a conclusão é manual."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pendente"
        CANCELED = "canceled", "Cancelado pelo proprietário"
        COMPLETED = "completed", "Concluído"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="closure_requests"
    )
    requested_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    reason = models.TextField(blank=True, max_length=1000, verbose_name="Motivo informado")
    requested_at = models.DateTimeField(auto_now_add=True)
    effective_at = models.DateTimeField(help_text="Fim do prazo para desistir.")
    # Só retoma a renovação quem este pedido cancelou.
    renewal_canceled = models.BooleanField(default=False)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolution_note = models.TextField(blank=True)

    class Meta:
        verbose_name = "Pedido de encerramento"
        verbose_name_plural = "Pedidos de encerramento"
        ordering = ["-requested_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["organization"], condition=Q(status="pending"), name="org_one_pending_closure"
            )
        ]

    def __str__(self) -> str:
        return f"Pedido de encerramento {self.pk} ({self.status})"
