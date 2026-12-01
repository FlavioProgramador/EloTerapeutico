from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.organizations.permissions import practices
from apps.organizations.services.tenant_context import ensure_request_organization
from apps.patients.selectors.patients import patients_accessible_to


class PatientReminderView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        user = request.user
        organization, membership = ensure_request_organization(
            request=request,
            required=True,
        )
        queryset = patients_accessible_to(
            user,
            organization=organization,
            membership=membership,
        )
        patient = get_object_or_404(queryset, pk=pk)
        # Inclui o terapeuta com quem o paciente é compartilhado; cargos administrativos, não.
        if not practices(membership):
            return Response(
                {"detail": "Seu papel não permite alterar os lembretes deste paciente."},
                status=status.HTTP_403_FORBIDDEN,
            )

        enabled = request.data.get("enabled")
        if not isinstance(enabled, bool):
            return Response(
                {"enabled": "Informe true ou false."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        patient.reminders_enabled = enabled
        patient.save(update_fields=["reminders_enabled", "updated_at"])
        log_access(
            request,
            AuditLog.Action.UPDATE,
            obj=patient,
            obj_repr=f"Lembretes do paciente #{patient.pk}",
        )
        return Response({"reminders_enabled": enabled})
