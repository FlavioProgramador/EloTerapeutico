"""Endpoint de consultas ainda não cobradas."""

from rest_framework.decorators import action
from rest_framework.response import Response

from apps.finances.integrations.scheduling import unbilled_appointments_for
from apps.organizations.models import OrganizationMembership
from apps.organizations.services.tenant_context import ensure_request_organization


class UnbilledAppointmentActionsMixin:
    @action(detail=False, methods=["get"], url_path="unbilled-appointments")
    def unbilled_appointments(self, request):
        organization, membership = ensure_request_organization(request=request, required=True)
        # Terapeutas veem só as próprias sessões; proprietário, administrador e
        # financeiro veem as da organização inteira.
        only_own = membership is None or membership.role == OrganizationMembership.Role.THERAPIST
        appointments = unbilled_appointments_for(
            actor=request.user,
            organization=organization,
            only_own=only_own,
        )
        return Response(
            [
                {
                    "id": item.id,
                    "patient_id": item.patient_id,
                    "patient_name": item.patient.full_name,
                    "start_time": item.start_time,
                    "end_time": item.end_time,
                    "session_value": str(item.session_value or "0.00"),
                }
                for item in appointments
            ]
        )
