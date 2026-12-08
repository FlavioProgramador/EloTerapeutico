"""Painel de respostas de um formulário e a marca de "revisada"."""

from __future__ import annotations

from django.core.exceptions import ValidationError as DjangoValidationError
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.forms.services import patient_forms
from apps.forms.services import responses as service
from apps.organizations.permissions import has_capability

from .base import FormsPagination, UserFormMixin
from .patient_forms import NO_STORE, PatientFormsMixin


class ReviewSerializer(serializers.Serializer):
    reviewed = serializers.BooleanField()


@extend_schema(
    tags=["forms"],
    parameters=[OpenApiParameter("tab", str, enum=list(service.TABS), description="new, reviewed ou waiting")],
)
class FormResponsesView(UserFormMixin, APIView):
    """Envios de um formulário a pacientes cujo prontuário a pessoa pode abrir."""

    pagination_class = FormsPagination

    def get(self, request, form_id: int):
        if not has_capability(request.organization_membership, "forms.view_answers"):
            raise PermissionDenied("Sem acesso às respostas dos formulários.")
        form = self.get_form(form_id)
        tab = request.query_params.get("tab", "new")
        if tab not in service.TABS:
            raise ValidationError({"tab": "Use new, reviewed ou waiting."})
        organization = self.get_organization()
        counts = service.response_counts(user=request.user, organization=organization, form_ids=[form.pk]).get(
            form.pk, {}
        )
        queryset = service.form_responses(user=request.user, organization=organization, form=form, tab=tab)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        response = paginator.get_paginated_response([service.response_row(item) for item in page or []])
        response.data["counts"] = {name: counts.get(name, 0) for name in service.TABS}
        response.data["form"] = {"id": form.pk, "name": form.name}
        for name, value in NO_STORE.items():
            response[name] = value
        return response


@extend_schema(tags=["forms"], request=ReviewSerializer)
class PatientFormReviewView(PatientFormsMixin, APIView):
    def post(self, request, patient_id: int, submission_id: int):
        patient = self.get_patient(patient_id)
        submission = self.get_submission(patient, submission_id)
        serializer = ReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reviewed = serializer.validated_data["reviewed"]
        try:
            submission = service.set_reviewed(actor=request.user, submission=submission, reviewed=reviewed)
        except DjangoValidationError as exc:
            raise ValidationError({"detail": exc.messages[0]}) from exc
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=submission,
            obj_repr=(
                f"Respostas do formulário #{submission.form_id} do paciente #{patient.pk} "
                + ("marcadas como revisadas" if reviewed else "de volta para novas")
            ),
        )
        return Response(patient_forms.submission_summary(submission), headers=NO_STORE)
