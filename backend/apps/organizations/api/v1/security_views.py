"""API da política de segurança da clínica, só para proprietário e administrador."""

from __future__ import annotations

from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.permissions import require_capability
from apps.organizations.services.security import security_state, set_mfa_requirement

from .views import _get_context


class OrganizationSecuritySerializer(serializers.Serializer):
    require_mfa = serializers.BooleanField()
    own_mfa_enabled = serializers.BooleanField(read_only=True)
    members_without_mfa = serializers.IntegerField(read_only=True)


@extend_schema(tags=["organizations"], request=OrganizationSecuritySerializer, responses=OrganizationSecuritySerializer)
class OrganizationSecurityView(APIView):
    def _organization(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "organization.manage_settings")
        return organization

    def _respond(self, request, organization) -> Response:
        return Response(security_state(actor=request.user, organization=organization))

    def get(self, request, organization_id):
        return self._respond(request, self._organization(request, organization_id))

    def patch(self, request, organization_id):
        organization = self._organization(request, organization_id)
        serializer = OrganizationSecuritySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        set_mfa_requirement(
            actor=request.user,
            organization=organization,
            required=serializer.validated_data["require_mfa"],
            request=request,
        )
        return self._respond(request, organization)
