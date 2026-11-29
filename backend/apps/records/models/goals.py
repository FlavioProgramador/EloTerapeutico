"""Metas terapêuticas do prontuário."""

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from apps.core.fields import EncryptedTextField

from .tenant import ClinicalTenantModel


class TreatmentGoal(ClinicalTenantModel):
    class Priority(models.TextChoices):
        LOW = "low", "Baixa"
        MEDIUM = "medium", "Média"
        HIGH = "high", "Alta"

    class Status(models.TextChoices):
        ACTIVE = "active", "Em andamento"
        PAUSED = "paused", "Pausada"
        COMPLETED = "completed", "Concluída"
        ARCHIVED = "archived", "Arquivada"

    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.PROTECT,
        related_name="records_treatmentgoal_items",
        db_index=True,
    )
    patient = models.ForeignKey(
        "patients.Patient",
        on_delete=models.PROTECT,
        related_name="treatment_goals",
    )
    title = models.CharField(max_length=180)
    description = EncryptedTextField(blank=True, default="")
    category = models.CharField(max_length=80, blank=True)
    priority = models.CharField(
        max_length=12,
        choices=Priority.choices,
        default=Priority.MEDIUM,
    )
    start_date = models.DateField(default=timezone.localdate)
    target_date = models.DateField(null=True, blank=True)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.ACTIVE,
        db_index=True,
    )
    progress = models.PositiveSmallIntegerField(
        default=0,
        validators=[MinValueValidator(0), MaxValueValidator(100)],
    )
    strategies = EncryptedTextField(blank=True, default="")
    evaluation_criteria = EncryptedTextField(blank=True, default="")
    observations = EncryptedTextField(blank=True, default="")
    sort_order = models.PositiveIntegerField(default=0)
    evolutions = models.ManyToManyField(
        "records.Evolution",
        blank=True,
        related_name="treatment_goals",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="treatment_goals_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["sort_order", "-priority", "created_at"]
        indexes = [
            models.Index(
                fields=["organization", "patient", "status"],
                name="goal_org_patient_idx",
            ),
            models.Index(
                fields=["patient", "status"],
                name="goal_patient_status_idx",
            ),
        ]

    def clean(self):
        super().clean()
        for evolution in self.evolutions.all() if self.pk else []:
            if (
                evolution.organization_id != self.organization_id
                or evolution.patient_id != self.patient_id
            ):
                raise ValidationError(
                    {"evolutions": "A evolução pertence a outro paciente ou organização."}
                )

    def archive(self):
        self.status = self.Status.ARCHIVED
        self.archived_at = timezone.now()
        self.save(update_fields=["status", "archived_at", "updated_at"])


class GoalProgressUpdate(ClinicalTenantModel):
    """Acompanhamento de uma meta: progresso e nota de uma sessão ou reavaliação.

    Guarda o histórico que dá a linha do tempo do plano; ``TreatmentGoal.progress``
    fica sempre com o valor do registro mais recente.
    """

    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.PROTECT,
        related_name="records_goalprogress_items",
        db_index=True,
    )
    patient = models.ForeignKey("patients.Patient", on_delete=models.PROTECT, related_name="goal_progress_updates")
    goal = models.ForeignKey(TreatmentGoal, on_delete=models.CASCADE, related_name="progress_updates")
    evolution = models.ForeignKey(
        "records.Evolution",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="goal_progress_updates",
    )
    progress = models.PositiveSmallIntegerField(validators=[MinValueValidator(0), MaxValueValidator(100)])
    note = EncryptedTextField(blank=True, default="")
    recorded_on = models.DateField(default=timezone.localdate)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="goal_progress_updates_created",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["recorded_on", "created_at"]
        indexes = [models.Index(fields=["goal", "recorded_on"], name="goal_progress_goal_idx")]

    def clean(self):
        super().clean()
        if self.goal_id and (self.goal.patient_id != self.patient_id or self.goal.organization_id != self.organization_id):
            raise ValidationError({"goal": "A meta pertence a outro paciente."})
        evolution = self.evolution if self.evolution_id else None
        if evolution is not None and (
            evolution.patient_id != self.patient_id or evolution.organization_id != self.organization_id
        ):
            raise ValidationError({"evolution": "A evolução pertence a outro paciente."})
