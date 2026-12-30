"""Tarefas de casa: envio pelo terapeuta e resposta do paciente no portal."""

from __future__ import annotations

import logging
from datetime import date, timedelta

from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone

from apps.core.public_errors import public_message
from apps.records.models import PatientTask

logger = logging.getLogger(__name__)

TITLE_MAX = 160
INSTRUCTIONS_MAX = 4000
COMMENT_MAX = 2000
# Tarefa feita continua no portal por um tempo, para a pessoa rever ou corrigir o comentário.
DONE_VISIBLE_DAYS = 30

Status = PatientTask.Status


def create_task(
    *, patient, actor, title: str, instructions: str = "", due_date: date | None = None, notify: bool = True
) -> tuple[PatientTask, str]:
    """Põe a tarefa no portal. Devolve também por que o e-mail não saiu (vazio se saiu ou não foi pedido)."""

    if due_date is not None and due_date < timezone.localdate():
        raise ValidationError({"due_date": "O prazo não pode estar no passado."})
    task = PatientTask(
        organization=patient.organization,
        patient=patient,
        title=title.strip(),
        instructions=instructions.strip(),
        due_date=due_date,
        created_by=actor,
    )
    task.full_clean()
    task.save()
    return task, _email_patient(task, actor) if notify else ""


def _email_patient(task: PatientTask, actor) -> str:
    """Avisa sem dizer o que é a tarefa: o conteúdo só aparece depois de entrar no portal."""

    from apps.communications.models import Communication
    from apps.communications.services import create_communication
    from apps.patients.services.registration import clinic_display_name, patient_first_name

    patient = task.patient
    if not (patient.email or "").strip():
        return "O paciente não tem e-mail cadastrado. Avise por outro canal."
    try:
        with transaction.atomic():
            create_communication(
                owner=patient.therapist,
                created_by=actor,
                organization=task.organization,
                patient=patient,
                channel=Communication.Channel.EMAIL,
                category=Communication.Category.PATIENT_MESSAGE,
                subject="Há algo novo para você no portal",
                body=(
                    f"Olá, {patient_first_name(patient)}!\n\n"
                    f"{clinic_display_name(task.organization)} deixou uma tarefa para você no portal do paciente. "
                    f"Entre com este mesmo e-mail:\n\n{settings.FRONTEND_URL.rstrip('/')}/portal\n\n"
                    "Se você não reconhece este envio, ignore esta mensagem."
                ),
                idempotency_key=f"patient-task:{task.pk}",
                source_event="records.task_sent",
                source_object_type="records.PatientTask",
                source_object_id=str(task.pk),
            )
    except (PermissionDenied, ValidationError) as exc:
        return public_message(exc)
    return ""


@transaction.atomic
def archive_task(task: PatientTask) -> PatientTask:
    """Tira a tarefa do portal; ela e a resposta continuam no prontuário."""

    current = PatientTask.objects.select_for_update().get(pk=task.pk)
    if current.status != Status.ARCHIVED:
        current.status = Status.ARCHIVED
        current.archived_at = timezone.now()
        current.save(update_fields=["status", "archived_at", "updated_at"])
    return current


def portal_tasks(patient):
    recent = timezone.now() - timedelta(days=DONE_VISIBLE_DAYS)
    return PatientTask.objects.filter(
        Q(status=Status.OPEN) | Q(status=Status.DONE, done_at__gte=recent),
        organization=patient.organization,
        patient=patient,
    ).order_by(F("done_at").asc(nulls_first=True), F("due_date").asc(nulls_last=True), "-pk")[:30]


@transaction.atomic
def respond(*, patient, task_id: int, done: bool, comment: str = "") -> PatientTask:
    """Resposta do paciente. Pode ser corrigida enquanto a tarefa estiver no portal."""

    task = (
        PatientTask.objects.select_for_update()
        .filter(pk=task_id, organization=patient.organization, patient=patient)
        .exclude(status=Status.ARCHIVED)
        .first()
    )
    if task is None:
        raise ValidationError("Esta tarefa não está mais disponível.")
    comment = comment.strip()
    if len(comment) > COMMENT_MAX:
        raise ValidationError(f"Escreva até {COMMENT_MAX} letras.")
    now = timezone.now()
    changed = comment != task.comment or done != (task.status == Status.DONE)
    task.comment = comment
    task.status = Status.DONE if done else Status.OPEN
    task.done_at = (task.done_at or now) if done else None
    if changed:
        task.responded_at = now
    task.save(update_fields=["comment", "status", "done_at", "responded_at", "updated_at"])
    if changed:
        transaction.on_commit(lambda: _notify(task))
    return task


def _notify(task: PatientTask) -> None:
    from apps.communications.services.system_notifications import notify_patient_task_answered

    notify_patient_task_answered(task=task)
