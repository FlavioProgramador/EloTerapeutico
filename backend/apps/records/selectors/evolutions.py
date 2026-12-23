"""Consultas autorizadas e otimizadas para evoluções clínicas."""

from __future__ import annotations

from django.db.models import Count, Prefetch, Q

from apps.scheduling.models import Appointment

from ..models import ClinicalDocument, Evolution
from ..services.evolution_security import has_explicit_records_permission


def evolutions_visible_to(user, queryset):
    """Confidenciais só para quem escreveu ou tem a permissão explícita."""

    if has_explicit_records_permission(user, "view_confidential_evolution"):
        return queryset.all()
    return queryset.filter(Q(is_confidential=False) | Q(created_by=user))


def confidential_omission_notice(user, patient) -> str:
    """HTML que avisa, no PDF exportado, que há evoluções fora do alcance de quem pediu.

    Exportar e ver são permissões distintas. Sem o aviso, o arquivo pareceria completo.
    """

    omitted = Evolution.objects.filter(patient=patient, is_confidential=True).exclude(created_by=user)
    if has_explicit_records_permission(user, "view_confidential_evolution") or not omitted.exists():
        return ""
    return (
        "<p><strong>Atenção:</strong> Este documento não inclui evoluções confidenciais de outros "
        "profissionais, porque quem o gerou não tem permissão para vê-las.</p>"
    )


def evolutions_for_patient(*, patient, user, status: str | None = None):
    active_docs_qs = ClinicalDocument.objects.filter(
        deleted_at__isnull=True,
        is_archived=False,
    ).order_by("created_at")

    queryset = (
        Evolution.objects.filter(patient=patient)
        .annotate(
            annotated_addenda_count=Count("addenda", distinct=True),
            annotated_docs_count=Count(
                "documents",
                filter=Q(documents__deleted_at__isnull=True, documents__is_archived=False),
                distinct=True,
            ),
            annotated_versions_count=Count("versions", distinct=True),
        )
        .select_related(
            "created_by",
            "clinical_data",
            "appointment",
            "appointment__therapist",
            "appointment__patient",
        )
        .prefetch_related(
            "versions",
            "treatment_goals",
            Prefetch("documents", queryset=active_docs_qs, to_attr="active_documents"),
        )
        .order_by("-session_date", "-created_at")
    )
    queryset = evolutions_visible_to(user, queryset)
    if status:
        queryset = queryset.filter(clinical_data__status=status)
    return queryset


def available_appointments_for_evolution(
    *,
    patient,
    include_cancelled: bool = False,
    limit: int = 100,
):
    queryset = (
        Appointment.objects.filter(patient=patient, evolution__isnull=True)
        .select_related("patient", "therapist")
        .order_by("-start_time")
    )
    if not include_cancelled:
        queryset = queryset.exclude(status=Appointment.Status.CANCELLED)
    return queryset[:limit]


def active_evolution_attachments(*, evolution):
    return evolution.documents.filter(
        deleted_at__isnull=True,
        is_archived=False,
    ).order_by("created_at")
