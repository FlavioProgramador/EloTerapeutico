"""API do encerramento da conta, só para o proprietário."""

from __future__ import annotations

from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.models import OrganizationMembership
from apps.organizations.services.closure import GRACE_DAYS, give_up_closure, pending_closure, request_closure

from .views import _get_context


class ClosureSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160)
    password = serializers.CharField(
        required=False, allow_blank=True, default="", trim_whitespace=False, max_length=512, write_only=True
    )
    reason = serializers.CharField(required=False, allow_blank=True, default="", max_length=1000)


def _raise(exc: DjangoValidationError) -> ValidationError:
    if hasattr(exc, "error_dict"):
        return ValidationError(exc.message_dict)
    return ValidationError({"detail": exc.messages[0]})


@extend_schema(tags=["organizations"], request=ClosureSerializer)
@method_decorator(ratelimit(key="user", rate="10/h", block=True, method="POST"), name="post")
class OrganizationClosureView(APIView):
    def _organization(self, request, organization_id) -> Any:
        organization, membership = _get_context(request, organization_id)
        if membership.role != OrganizationMembership.Role.OWNER:
            raise PermissionDenied("Só o proprietário pode encerrar a conta.")
        return organization

    @staticmethod
    def _respond(request, organization, code=status.HTTP_200_OK, **extra) -> Response:
        closure = pending_closure(organization)
        return Response(
            {
                "pending": closure is not None,
                "requested_at": closure.requested_at if closure else None,
                "effective_at": closure.effective_at if closure else None,
                "renewal_canceled": bool(closure and closure.renewal_canceled),
                "grace_days": GRACE_DAYS,
                "requires_password": request.user.has_usable_password(),
                **extra,
            },
            status=code,
            headers={"Cache-Control": "no-store"},
        )

    def get(self, request, organization_id):
        return self._respond(request, self._organization(request, organization_id))

    def post(self, request, organization_id):
        organization = self._organization(request, organization_id)
        serializer = ClosureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            request_closure(
                actor=request.user, organization=organization, request=request, **serializer.validated_data
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return self._respond(request, organization, status.HTTP_201_CREATED)

    def delete(self, request, organization_id):
        organization = self._organization(request, organization_id)
        try:
            resumed = give_up_closure(actor=request.user, organization=organization, request=request)
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return self._respond(request, organization, renewal_resumed=resumed)
