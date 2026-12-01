"""Action HTTP da exportação dos dados de um paciente."""

from __future__ import annotations

from collections.abc import Callable

from django.http import HttpResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied

from apps.audit.models import AuditLog
from apps.audit.services import log_access

from ..models import Patient
from ..services.data_export import SECTIONS, allowed_sections, build_patient_archive


class PatientDataExportSerializer(serializers.Serializer):
    sections = serializers.MultipleChoiceField(choices=sorted(SECTIONS), allow_empty=False)


class PatientDataExportActions:
    # Fornecido pelo ViewSet que recebe este mixin.
    get_object: Callable[[], Patient]

    @extend_schema(request=PatientDataExportSerializer, responses={(200, "application/zip"): bytes})
    @method_decorator(ratelimit(key="user", rate="20/h", block=True, method="POST"))
    @action(detail=True, methods=["post"], url_path="export-data")
    def export_data(self, request, pk=None):
        patient = self.get_object()
        serializer = PatientDataExportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        sections = set(serializer.validated_data["sections"])
        membership = request.organization_membership
        if sections - allowed_sections(request.user, patient, membership):
            raise PermissionDenied("Seu papel não permite exportar parte dos dados escolhidos.")
        content = build_patient_archive(
            patient=patient, sections=sections, actor=request.user, membership=membership
        )
        log_access(
            request,
            AuditLog.Action.EXPORT,
            obj=patient,
            obj_repr=f"Dados do paciente #{patient.pk}: {', '.join(sorted(sections))}",
        )
        response = HttpResponse(content, content_type="application/zip")
        # Sem o nome do paciente: o arquivo costuma parar em pastas compartilhadas.
        filename = f"paciente-{patient.pk}-{timezone.localdate():%Y-%m-%d}.zip"
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Cache-Control"] = "no-store, private, max-age=0"
        return response
