"""Plano terapêutico: acompanhamento sessão a sessão das metas e o resumo para reavaliação."""

from __future__ import annotations

from datetime import date

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.records.models import Evolution, GoalProgressUpdate, TreatmentGoal


@transaction.atomic
def record_progress(
    *,
    goal: TreatmentGoal,
    actor,
    progress: int,
    note: str = "",
    evolution_id: int | None = None,
    recorded_on: date | None = None,
) -> GoalProgressUpdate:
    goal = TreatmentGoal.objects.select_for_update().get(pk=goal.pk)
    if goal.status == TreatmentGoal.Status.ARCHIVED:
        raise ValidationError("Meta arquivada não recebe acompanhamento.")
    if not 0 <= progress <= 100:
        raise ValidationError({"progress": "O progresso vai de 0 a 100."})
    recorded_on = recorded_on or timezone.localdate()
    if recorded_on > timezone.localdate():
        raise ValidationError({"recorded_on": "A data não pode ser no futuro."})
    evolution = None
    if evolution_id:
        evolution = Evolution.objects.filter(
            pk=evolution_id, patient_id=goal.patient_id, organization_id=goal.organization_id
        ).first()
        if evolution is None:
            raise ValidationError({"evolution": "Evolução não encontrada para este paciente."})
    update = GoalProgressUpdate.objects.create(
        organization_id=goal.organization_id,
        patient_id=goal.patient_id,
        goal=goal,
        evolution=evolution,
        progress=progress,
        note=(note or "").strip()[:4000],
        recorded_on=recorded_on,
        created_by=actor,
    )
    # O progresso da meta acompanha o registro mais recente (por data).
    latest = goal.progress_updates.order_by("-recorded_on", "-created_at").first()
    fields = ["updated_at"]
    if latest is not None and latest.progress != goal.progress:
        goal.progress = latest.progress
        fields.append("progress")
    goal.save(update_fields=fields)
    if evolution is not None:
        goal.evolutions.add(evolution)
    return update


def serialize_update(update: GoalProgressUpdate) -> dict[str, object]:
    return {
        "id": update.pk,
        "progress": update.progress,
        "note": update.note,
        "recorded_on": update.recorded_on,
        "evolution": update.evolution_id,
        "created_by": update.created_by.full_name if update.created_by_id else "",
        "created_at": update.created_at,
    }


def plan_summary(patient) -> dict[str, object]:
    """Resumo do plano: cada meta com a linha do tempo de progresso, para relatório e reavaliação."""

    today = timezone.localdate()
    goals = (
        TreatmentGoal.objects.filter(patient=patient, organization=patient.organization)
        .exclude(status=TreatmentGoal.Status.ARCHIVED)
        .prefetch_related("progress_updates__created_by", "evolutions")
        .order_by("sort_order", "created_at")
    )
    items = []
    counts = {status: 0 for status in TreatmentGoal.Status.values}
    for goal in goals:
        counts[goal.status] += 1
        updates = list(goal.progress_updates.all())
        last = updates[-1] if updates else None
        items.append(
            {
                "id": goal.pk,
                "title": goal.title,
                "description": goal.description,
                "category": goal.category,
                "priority": goal.priority,
                "priority_display": goal.get_priority_display(),
                "status": goal.status,
                "status_display": goal.get_status_display(),
                "start_date": goal.start_date,
                "target_date": goal.target_date,
                "is_overdue": bool(
                    goal.target_date and goal.target_date < today and goal.status != TreatmentGoal.Status.COMPLETED
                ),
                "progress": goal.progress,
                "initial_progress": updates[0].progress if updates else goal.progress,
                "strategies": goal.strategies,
                "evaluation_criteria": goal.evaluation_criteria,
                "sessions_worked": len({update.evolution_id for update in updates if update.evolution_id})
                or goal.evolutions.count(),
                "last_update": last.recorded_on if last else None,
                "updates": [serialize_update(update) for update in updates],
            }
        )
    active = [item for item in items if item["status"] != TreatmentGoal.Status.COMPLETED]
    return {
        "patient_name": patient.display_name or patient.full_name,
        "generated_at": timezone.now(),
        "counts": counts,
        "average_progress": round(sum(item["progress"] for item in active) / len(active)) if active else None,
        "goals": items,
    }
