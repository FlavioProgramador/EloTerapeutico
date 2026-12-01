"""Histórico de escalas padronizadas de um paciente (para o gráfico do prontuário)."""

from __future__ import annotations

from django.core.exceptions import ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.forms.services.scales import SCALES, apply_scale, definitions, scale_history
from apps.forms.views.base import UserFormMixin
from apps.patients.models import Patient
from apps.patients.services.access_control import can_access_clinical_record


class PatientScaleHistoryView(UserFormMixin, APIView):
    def get(self, request):
        patient_id = request.query_params.get("patient", "")
        if not patient_id.isdigit():
            raise ValidationError({"patient": "Informe o paciente."})
        patient = get_object_or_404(Patient.objects.filter(organization=self.get_organization()), pk=int(patient_id))
        # Pontuação é dado clínico: mesma regra do prontuário (recepção e financeiro não veem).
        if not can_access_clinical_record(request.user, patient):
            raise PermissionDenied("Sem acesso ao prontuário deste paciente.")
        return Response({"scales": scale_history(patient)})


class ScaleDefinitionsView(UserFormMixin, APIView):
    def get(self, request):
        return Response({"scales": definitions()})


class _ApplySerializer(serializers.Serializer):
    patient = serializers.IntegerField(min_value=1)
    scale = serializers.ChoiceField(choices=sorted(SCALES))
    answers = serializers.DictField(child=serializers.CharField(max_length=120), allow_empty=False)


class ApplyScaleView(UserFormMixin, APIView):
    """Aplicação assistida no consultório (o terapeuta registra as respostas do paciente)."""

    def post(self, request):
        serializer = _ApplySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        organization = self.get_organization()
        patient = get_object_or_404(Patient.objects.filter(organization=organization), pk=data["patient"])
        if not can_access_clinical_record(request.user, patient, capability="records.create"):
            raise PermissionDenied("Sem acesso ao prontuário deste paciente.")
        try:
            submission = apply_scale(
                actor=request.user,
                organization=organization,
                patient=patient,
                scale_key=data["scale"],
                answers=data["answers"],
            )
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict if hasattr(exc, "message_dict") else exc.messages) from exc
        return Response(
            {
                "id": submission.pk,
                "score": submission.score,
                "band": submission.score_band,
                "needs_attention": bool(submission.score_flags),
            },
            status=status.HTTP_201_CREATED,
        )
