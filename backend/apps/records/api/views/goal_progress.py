"""Plano terapêutico: acompanhamento das metas e resumo para reavaliação."""

from __future__ import annotations

from django.core.exceptions import ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.patients.services.access_control import can_access_clinical_record
from apps.records.api.views.clinical_views import ClinicalPatientMixin
from apps.records.models import TreatmentGoal
from apps.records.services.goal_progress import plan_summary, record_progress, serialize_update


class _ProgressSerializer(serializers.Serializer):
    progress = serializers.IntegerField(min_value=0, max_value=100)
    note = serializers.CharField(max_length=4000, required=False, allow_blank=True)
    evolution = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    recorded_on = serializers.DateField(required=False)


class GoalProgressView(ClinicalPatientMixin, APIView):
    def _goal(self, pk) -> TreatmentGoal:
        goal = get_object_or_404(TreatmentGoal.objects.select_related("patient"), pk=pk)
        self.get_patient(goal.patient_id)
        return goal

    def get(self, request, pk):
        goal = self._goal(pk)
        updates = goal.progress_updates.select_related("created_by").order_by("recorded_on", "created_at")
        return Response([serialize_update(update) for update in updates])

    def post(self, request, pk):
        goal = self._goal(pk)
        if not can_access_clinical_record(request.user, goal.patient, capability="records.update"):
            self.permission_denied(request, message="Você não pode registrar acompanhamento neste prontuário.")
        serializer = _ProgressSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            update = record_progress(
                goal=goal,
                actor=request.user,
                progress=data["progress"],
                note=data.get("note", ""),
                evolution_id=data.get("evolution"),
                recorded_on=data.get("recorded_on"),
            )
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict if hasattr(exc, "message_dict") else exc.messages) from exc
        log_access(request, AuditLog.Action.UPDATE, obj=goal, obj_repr=f"Acompanhamento da meta #{goal.pk}")
        return Response(serialize_update(update), status=status.HTTP_201_CREATED)


class TreatmentPlanSummaryView(ClinicalPatientMixin, APIView):
    def get(self, request, patient_id):
        patient = self.get_patient(patient_id)
        log_access(request, AuditLog.Action.VIEW, obj=patient, obj_repr=f"Resumo do plano terapêutico #{patient.pk}")
        return Response(plan_summary(patient))
