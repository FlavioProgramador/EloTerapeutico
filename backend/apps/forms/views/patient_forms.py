"""Formulários de um paciente: enviar por link, acompanhar e ler as respostas."""

from __future__ import annotations

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.core.exceptions import ValidationError as DjangoValidationError
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.communications.services import CommunicationBlocked
from apps.core.public_errors import public_message
from apps.forms.services import patient_forms as service
from apps.forms.views.base import UserFormMixin
from apps.patients.models import Patient
from apps.patients.services.access_control import can_access_clinical_record, can_manage_patient

NO_STORE = {"Cache-Control": "no-store, private, max-age=0"}


class SendFormSerializer(serializers.Serializer):
    form = serializers.IntegerField(min_value=1, required=False)
    template = serializers.IntegerField(min_value=1, required=False)

    def validate(self, attrs):
        if len(attrs) != 1:
            raise serializers.ValidationError("Escolha um formulário ou um modelo.")
        return attrs


class PatientFormsMixin(UserFormMixin):
    def get_patient(self, patient_id: int, *, manage: bool = False) -> Patient:
        request = self.request  # type: ignore[attr-defined]
        patient = get_object_or_404(Patient.objects.filter(organization=self.get_organization()), pk=patient_id)
        membership = request.organization_membership
        # Respostas são dado clínico: mesma regra do prontuário.
        if not can_access_clinical_record(request.user, patient, membership=membership):
            raise PermissionDenied("Sem acesso ao prontuário deste paciente.")
        if manage and not can_manage_patient(request.user, patient, membership=membership):
            raise PermissionDenied("Você não pode enviar formulários a este paciente.")
        return patient

    def get_submission(self, patient: Patient, submission_id: int):
        return get_object_or_404(service.patient_submissions(patient), pk=submission_id)


@extend_schema(tags=["forms"], request=SendFormSerializer)
class PatientFormsView(PatientFormsMixin, APIView):
    def get(self, request, patient_id: int):
        patient = self.get_patient(patient_id)
        organization = self.get_organization()
        can_send = can_manage_patient(request.user, patient, membership=request.organization_membership)
        return Response(
            {
                "can_send": can_send,
                "forms": [
                    {"id": form.pk, "name": form.name, "category": form.get_category_display()}
                    for form in service.sendable_forms(user=request.user, organization=organization).order_by("name")
                ],
                "templates": [
                    {"id": template.pk, "name": template.name, "category": template.get_category_display()}
                    for template in service.sendable_templates(user=request.user, organization=organization)
                ],
                "submissions": [service.submission_summary(item) for item in service.patient_submissions(patient)],
            },
            headers=NO_STORE,
        )

    def post(self, request, patient_id: int):
        patient = self.get_patient(patient_id, manage=True)
        serializer = SendFormSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        organization = self.get_organization()
        data = serializer.validated_data
        if "form" in data:
            form = get_object_or_404(
                service.sendable_forms(user=request.user, organization=organization), pk=data["form"]
            )
        else:
            template = get_object_or_404(
                service.sendable_templates(user=request.user, organization=organization), pk=data["template"]
            )
            form = service.form_from_template(actor=request.user, organization=organization, template=template)
        try:
            submission, created = service.send_form(actor=request.user, patient=patient, form=form)
            path = service.issue_link(submission)
        except DjangoValidationError as exc:
            raise ValidationError({"detail": exc.messages[0]}) from exc
        log_access(
            request,
            AuditLog.Action.CREATE,
            obj=submission,
            obj_repr=f"Link do formulário #{form.pk} para o paciente #{patient.pk}",
        )
        return Response(
            {
                **service.submission_summary(submission),
                "path": path,
                "reused": not created,
                "automatic_delivery": created and service.has_automatic_delivery(submission),
            },
            status=status.HTTP_201_CREATED,
            headers=NO_STORE,
        )


@extend_schema(tags=["forms"], request=None)
class PatientFormDetailView(PatientFormsMixin, APIView):
    def get(self, request, patient_id: int, submission_id: int):
        patient = self.get_patient(patient_id)
        submission = self.get_submission(patient, submission_id)
        log_access(
            request,
            AuditLog.Action.VIEW,
            obj=submission,
            obj_repr=f"Respostas do formulário #{submission.form_id} do paciente #{patient.pk}",
        )
        return Response(
            {
                **service.submission_summary(submission),
                "answers": service.submission_answers(submission),
            },
            headers=NO_STORE,
        )


@extend_schema(tags=["forms"], request=None)
class PatientFormLinkView(PatientFormsMixin, APIView):
    def post(self, request, patient_id: int, submission_id: int):
        patient = self.get_patient(patient_id, manage=True)
        submission = self.get_submission(patient, submission_id)
        try:
            path = service.issue_link(submission)
        except DjangoValidationError as exc:
            raise ValidationError({"detail": exc.messages[0]}) from exc
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=submission,
            obj_repr=f"Novo link do formulário #{submission.form_id} para o paciente #{patient.pk}",
        )
        return Response({**service.submission_summary(submission), "path": path}, headers=NO_STORE)


@extend_schema(tags=["forms"], request=None)
@method_decorator(ratelimit(key="user", rate="30/h", block=True, method="POST"), name="post")
class PatientFormEmailView(PatientFormsMixin, APIView):
    def post(self, request, patient_id: int, submission_id: int):
        patient = self.get_patient(patient_id, manage=True)
        submission = self.get_submission(patient, submission_id)
        try:
            communication = service.send_by_email(actor=request.user, submission=submission)
        except (CommunicationBlocked, DjangoPermissionDenied, DjangoValidationError) as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_409_CONFLICT)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=submission,
            obj_repr=f"Formulário #{submission.form_id} enviado por e-mail ao paciente #{patient.pk}",
        )
        return Response({"status": communication.status}, status=status.HTTP_202_ACCEPTED)


@extend_schema(tags=["forms"], request=None)
class PatientFormCancelView(PatientFormsMixin, APIView):
    def post(self, request, patient_id: int, submission_id: int):
        patient = self.get_patient(patient_id, manage=True)
        submission = self.get_submission(patient, submission_id)
        try:
            submission = service.cancel_submission(submission)
        except DjangoValidationError as exc:
            raise ValidationError({"detail": exc.messages[0]}) from exc
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=submission,
            obj_repr=f"Envio do formulário #{submission.form_id} ao paciente #{patient.pk} cancelado",
        )
        return Response(service.submission_summary(submission))
