"""Tarefas de casa do paciente, no prontuário."""

from __future__ import annotations

from django.core.exceptions import ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.patients.services.access_control import can_access_clinical_record
from apps.records.api.views.clinical_views import ClinicalPatientMixin
from apps.records.models import PatientTask
from apps.records.services.patient_tasks import INSTRUCTIONS_MAX, TITLE_MAX, archive_task, create_task


class PatientTaskSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source="created_by.full_name", read_only=True)

    class Meta:
        model = PatientTask
        fields = (
            "id",
            "title",
            "instructions",
            "due_date",
            "status",
            "comment",
            "responded_at",
            "done_at",
            "archived_at",
            "created_by_name",
            "created_at",
        )
        read_only_fields = fields


class PatientTaskCreateSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=TITLE_MAX)
    instructions = serializers.CharField(max_length=INSTRUCTIONS_MAX, required=False, allow_blank=True)
    due_date = serializers.DateField(required=False, allow_null=True)
    notify = serializers.BooleanField(default=True)


class _TaskView(ClinicalPatientMixin, APIView):
    def writable_patient(self, patient_id):
        patient = self.get_patient(patient_id)
        if not can_access_clinical_record(self.request.user, patient, capability="records.update"):
            self.permission_denied(self.request, message="Você não pode mudar as tarefas deste prontuário.")
        return patient


class PatientTaskListCreateView(_TaskView):
    @extend_schema(responses=PatientTaskSerializer(many=True))
    def get(self, request, patient_id):
        tasks = PatientTask.objects.filter(patient=self.get_patient(patient_id)).select_related("created_by")
        return Response(PatientTaskSerializer(tasks[:200], many=True).data)

    @extend_schema(request=PatientTaskCreateSerializer, responses={201: PatientTaskSerializer})
    def post(self, request, patient_id):
        patient = self.writable_patient(patient_id)
        serializer = PatientTaskCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            task, email_problem = create_task(patient=patient, actor=request.user, **serializer.validated_data)
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict if hasattr(exc, "error_dict") else exc.messages) from exc
        log_access(request, AuditLog.Action.CREATE, obj=task, obj_repr=f"Tarefa #{task.pk} enviada ao paciente")
        return Response(
            {**PatientTaskSerializer(task).data, "email_problem": email_problem}, status=status.HTTP_201_CREATED
        )


class PatientTaskDetailView(_TaskView):
    @extend_schema(request=None, responses={204: None})
    def delete(self, request, pk):
        task = get_object_or_404(PatientTask, pk=pk)
        self.writable_patient(task.patient_id)
        archive_task(task)
        log_access(request, AuditLog.Action.UPDATE, obj=task, obj_repr=f"Tarefa #{task.pk} retirada do portal")
        return Response(status=status.HTTP_204_NO_CONTENT)
