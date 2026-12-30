"""Tarefas de casa enviadas ao paciente pelo portal."""

from django.conf import settings
from django.db import models

from apps.core.fields import EncryptedTextField

from .tenant import ClinicalTenantModel


class PatientTask(ClinicalTenantModel):
    """O que o terapeuta combinou para fazer entre as sessões.

    É separada da evolução de propósito: tudo aqui é escrito para o paciente ler.
    """

    class Status(models.TextChoices):
        OPEN = "open", "Enviada"
        DONE = "done", "Feita"
        ARCHIVED = "archived", "Retirada"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.PROTECT, related_name="patient_tasks", db_index=True
    )
    patient = models.ForeignKey("patients.Patient", on_delete=models.PROTECT, related_name="tasks")
    title = EncryptedTextField()
    instructions = EncryptedTextField(blank=True, default="")
    due_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    # Escrito pelo paciente. Não entra sozinho na evolução.
    comment = EncryptedTextField(blank=True, default="")
    responded_at = models.DateTimeField(null=True, blank=True)
    done_at = models.DateTimeField(null=True, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="patient_tasks_created"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-pk"]
        verbose_name = "Tarefa do paciente"
        verbose_name_plural = "Tarefas do paciente"
        indexes = [models.Index(fields=["organization", "patient", "status"], name="patient_task_org_idx")]

    def __str__(self) -> str:
        return f"Tarefa #{self.pk} ({self.status})"
