from rest_framework.decorators import action
from rest_framework.response import Response

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited, practicing_q
from apps.organizations.services.tenant_context import ensure_request_organization
from apps.patients.api.serializers.professional_serializers import PatientProfessionalOptionSerializer
from apps.users.models import User


class PatientFormActions:
    @action(detail=False, methods=["get"], url_path="professionals")
    def professionals(self, request):
        # Sem o filtro da organização, a lista trazia profissionais de outras clínicas.
        organization, membership = ensure_request_organization(request=request, required=True)
        if is_limited(membership, "patients"):
            queryset = User.objects.filter(pk=request.user.pk, is_active=True)
        else:
            queryset = User.objects.filter(
                role=User.Role.THERAPIST,
                is_active=True,
                pk__in=OrganizationMembership.objects.filter(
                    practicing_q(),
                    organization=organization,
                    status=OrganizationMembership.Status.ACTIVE,
                ).values("user_id"),
            ).order_by("full_name")
        return Response(PatientProfessionalOptionSerializer(queryset, many=True).data)
