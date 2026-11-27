"""Ações do terapeuta sobre o link de cadastro do paciente."""

from collections.abc import Callable

from django.core.exceptions import PermissionDenied, ValidationError
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.communications.services import CommunicationBlocked

from ..models import Patient
from ..services.registration import (
    RegistrationApplyConflict,
    RegistrationLinkUnavailable,
    active_invite_for_token,
    apply_submission,
    discard_submission,
    issue_registration_invite,
    pending_submission,
    registration_status,
    send_invite_by_email,
    submission_review,
)

NO_STORE = {"Cache-Control": "no-store, private, max-age=0"}


def _error_message(exc: Exception) -> str:
    messages = getattr(exc, "messages", None)
    if messages:
        return " ".join(str(message) for message in messages)
    return str(exc) or "Não foi possível concluir a ação."


class PatientInviteActions:
    # Fornecido pelo ViewSet que recebe este mixin.
    get_object: Callable[[], Patient]

    def _forbid_secretary(self, request):
        if getattr(request.user, "is_secretary", False):
            return Response(
                {"detail": "Seu perfil não pode gerenciar links de cadastro."},
                status=status.HTTP_403_FORBIDDEN,
            )
        return None

    @action(detail=True, methods=["get", "post"], url_path="registration-link")
    def registration_link(self, request, pk=None):
        patient = self.get_object()
        if request.method == "GET":
            return Response(registration_status(patient), headers=NO_STORE)

        denied = self._forbid_secretary(request)
        if denied:
            return denied
        issued = issue_registration_invite(patient=patient, actor=request.user)
        log_access(
            request,
            AuditLog.Action.CREATE,
            obj=patient,
            obj_repr=f"Link de cadastro do paciente #{patient.pk}",
        )
        return Response(
            {
                "path": issued.path,
                "url": issued.url,
                "expires_at": issued.invite.expires_at,
                "status": registration_status(patient),
            },
            status=status.HTTP_201_CREATED,
            headers=NO_STORE,
        )

    @action(detail=True, methods=["post"], url_path="registration-link-email")
    def registration_link_email(self, request, pk=None):
        patient = self.get_object()
        denied = self._forbid_secretary(request)
        if denied:
            return denied
        raw_token = str(request.data.get("token") or "")
        try:
            invite = active_invite_for_token(patient=patient, raw_token=raw_token)
        except RegistrationLinkUnavailable:
            return Response(
                {"detail": "Este link não está mais ativo. Gere um novo link para enviar."},
                status=status.HTTP_409_CONFLICT,
            )
        try:
            communication = send_invite_by_email(
                patient=patient,
                invite=invite,
                raw_token=raw_token,
                actor=request.user,
            )
        except (CommunicationBlocked, PermissionDenied, ValidationError) as exc:
            return Response({"detail": _error_message(exc)}, status=status.HTTP_409_CONFLICT)
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=patient,
            obj_repr=f"Link de cadastro enviado por e-mail ao paciente #{patient.pk}",
        )
        return Response(
            {"communication_id": communication.pk, "status": communication.status},
            status=status.HTTP_202_ACCEPTED,
        )

    @action(detail=True, methods=["get"], url_path="registration-submission")
    def registration_submission(self, request, pk=None):
        patient = self.get_object()
        submission = pending_submission(patient)
        if submission is None:
            return Response(
                {"detail": "Não há cadastro aguardando revisão."},
                status=status.HTTP_404_NOT_FOUND,
            )
        log_access(
            request,
            AuditLog.Action.VIEW,
            obj=patient,
            obj_repr=f"Revisão do cadastro enviado pelo paciente #{patient.pk}",
        )
        return Response(submission_review(patient, submission), headers=NO_STORE)

    @action(detail=True, methods=["post"], url_path="registration-submission-review")
    def registration_submission_review(self, request, pk=None):
        patient = self.get_object()
        denied = self._forbid_secretary(request)
        if denied:
            return denied
        decision = str(request.data.get("decision") or "")
        submission = pending_submission(patient)
        if submission is None or str(submission.pk) != str(request.data.get("submission_id")):
            return Response(
                {"detail": "Este cadastro já foi revisado ou não existe mais."},
                status=status.HTTP_409_CONFLICT,
            )
        if decision == "discard":
            discard_submission(submission=submission, actor=request.user)
            message = "descartado"
        elif decision == "apply":
            try:
                apply_submission(patient=patient, submission=submission, actor=request.user)
            except RegistrationApplyConflict as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_409_CONFLICT)
            except ValidationError as exc:
                detail = getattr(exc, "message_dict", None) or {"detail": _error_message(exc)}
                return Response(detail, status=status.HTTP_400_BAD_REQUEST)
            message = "aplicado"
        else:
            return Response(
                {"decision": "Use 'apply' ou 'discard'."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=patient,
            obj_repr=f"Cadastro enviado pelo paciente #{patient.pk} {message}",
        )
        patient.refresh_from_db()
        return Response(registration_status(patient), headers=NO_STORE)
