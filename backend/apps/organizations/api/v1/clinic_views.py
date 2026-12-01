"""API da clínica: dados, banco, logo, registro profissional e feriados."""

from __future__ import annotations

import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import SAFE_METHODS
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.models import ClinicHoliday, ProfessionalProfile
from apps.organizations.permissions import has_capability, is_limited, practices, require_capability
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.organizations.selectors.setup import clinic_setup
from apps.organizations.services.clinic import (
    add_national_holidays,
    delete_holiday,
    ensure_clinic_profile,
    save_holiday,
    update_clinic,
    update_clinic_bank,
    update_clinic_professional,
    update_clinic_setup,
)
from apps.users.models import PracticeSettings

from .clinic_serializers import (
    ClinicBankSerializer,
    ClinicHolidaySerializer,
    ClinicProfessionalSerializer,
    ClinicSerializer,
    ClinicSetupSerializer,
)
from .views import _get_context

SCHEDULE_FIELDS = frozenset({"timezone", "grid_minutes", "day_start", "day_end", "alert_conflicts"})


def can_manage_bank(membership) -> bool:
    """Conta da clínica: gestão ou financeiro. Terapeuta da equipe não vê."""

    return has_capability(membership, "finances.manage") and not is_limited(membership, "finances")


def _clinic_response(organization, membership) -> Response:
    return Response(
        {
            **ClinicSerializer(get_clinic_profile(organization)).data,
            "can_manage": has_capability(membership, "settings.clinic_manage"),
            "can_view_bank": has_capability(membership, "settings.bank_view"),
            "can_manage_bank": has_capability(membership, "settings.bank_manage"),
            "can_practice": practices(membership),
        }
    )


@extend_schema(tags=["organizations"], request=ClinicSerializer, responses=ClinicSerializer)
class ClinicView(APIView):
    def get(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "organization.view")
        return _clinic_response(organization, membership)

    def patch(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        # A mesma rota serve a duas seções: cada campo exige a da sua.
        sent = set(request.data)
        if sent & SCHEDULE_FIELDS:
            require_capability(membership, "settings.schedule_manage")
        if not sent or sent - SCHEDULE_FIELDS:
            require_capability(membership, "settings.clinic_manage")
        serializer = ClinicSerializer(get_clinic_profile(organization), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        profile = update_clinic(
            actor=request.user, organization=organization, data=serializer.flat_data(), request=request
        )
        return _clinic_response(profile.organization, membership)


@extend_schema(tags=["organizations"], request=ClinicBankSerializer, responses=ClinicBankSerializer)
class ClinicBankView(APIView):
    def _organization(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        action = "view" if request.method in SAFE_METHODS else "manage"
        if not has_capability(membership, f"settings.bank_{action}"):
            raise PermissionDenied("Seu papel não permite acessar os dados bancários da clínica.")
        return organization

    @staticmethod
    def _respond(profile) -> Response:
        return Response(ClinicBankSerializer(profile).data, headers={"Cache-Control": "no-store"})

    def get(self, request, organization_id):
        return self._respond(get_clinic_profile(self._organization(request, organization_id)))

    def patch(self, request, organization_id):
        organization = self._organization(request, organization_id)
        serializer = ClinicBankSerializer(get_clinic_profile(organization), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        profile = update_clinic_bank(
            actor=request.user, organization=organization, data=dict(serializer.validated_data), request=request
        )
        return self._respond(profile)


@extend_schema(tags=["organizations"], responses=ClinicSerializer)
class ClinicLogoView(APIView):
    parser_classes = [MultiPartParser]

    def get(self, request, organization_id):
        from apps.users.api.settings_views import _image_response

        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "organization.view")
        return _image_response(get_clinic_profile(organization).logo)

    def post(self, request, organization_id):
        from apps.users.api.settings_views import _store_image, _upload_from

        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "settings.clinic_manage")
        profile = ensure_clinic_profile(organization)
        try:
            _store_image(profile.logo, _upload_from(request), prefix=f"clinic-{profile.pk}")
        except DjangoValidationError as exc:
            raise ValidationError({"file": exc.messages}) from exc
        return _clinic_response(organization, membership)

    def delete(self, request, organization_id):
        from apps.users.api.settings_views import _delete_stored_file

        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "settings.clinic_manage")
        profile = get_clinic_profile(organization)
        if not profile.logo:
            raise Http404
        storage, name = profile.logo.storage, profile.logo.name
        profile.logo = None
        profile.save(update_fields=["logo", "updated_at"])
        _delete_stored_file(storage, name)
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["organizations"], request=ClinicProfessionalSerializer, responses=ClinicProfessionalSerializer)
class ClinicProfessionalView(APIView):
    """Registro profissional do próprio usuário (conselho, número, UF e CPF)."""

    def _membership(self, request, organization_id):
        _, membership = _get_context(request, organization_id)
        if not practices(membership):
            raise PermissionDenied("O registro profissional é de quem atende.")
        return membership

    @staticmethod
    def _respond(membership) -> Response:
        user = membership.user
        profile = ProfessionalProfile.objects.filter(membership=membership).first()
        document = PracticeSettings.objects.filter(user=user).values_list("document", flat=True).first() or ""
        return Response(
            {
                "council_type": user.council_type or "",
                "crp_number": user.crp_number or "",
                "council_region": profile.council_region if profile else "",
                "cpf": document if len(re.sub(r"\D", "", document)) == 11 else "",
            },
            headers={"Cache-Control": "no-store"},
        )

    def get(self, request, organization_id):
        return self._respond(self._membership(request, organization_id))

    def patch(self, request, organization_id):
        membership = self._membership(request, organization_id)
        serializer = ClinicProfessionalSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        update_clinic_professional(membership=membership, data=dict(serializer.validated_data), request=request)
        return self._respond(membership)


def _save_holiday(request, organization, holiday, status_code) -> Response:
    serializer = ClinicHolidaySerializer(holiday, data=request.data, partial=holiday is not None)
    serializer.is_valid(raise_exception=True)
    try:
        saved = save_holiday(
            actor=request.user,
            organization=organization,
            data=dict(serializer.validated_data),
            holiday=holiday,
            request=request,
        )
    except DjangoValidationError as exc:
        raise ValidationError(exc.message_dict) from exc
    return Response(ClinicHolidaySerializer(saved).data, status=status_code)


@extend_schema(tags=["organizations"], request=ClinicHolidaySerializer, responses=ClinicHolidaySerializer(many=True))
class ClinicHolidaysView(APIView):
    def get(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "organization.view")
        rows = ClinicHoliday.objects.filter(organization=organization)
        return Response(ClinicHolidaySerializer(rows, many=True).data)

    def post(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "settings.holidays_manage")
        return _save_holiday(request, organization, None, status.HTTP_201_CREATED)


@extend_schema(tags=["organizations"], request=ClinicHolidaySerializer, responses=ClinicHolidaySerializer)
class ClinicHolidayDetailView(APIView):
    def _holiday(self, request, organization_id, holiday_id):
        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "settings.holidays_manage")
        return organization, get_object_or_404(ClinicHoliday, pk=holiday_id, organization=organization)

    def patch(self, request, organization_id, holiday_id):
        organization, holiday = self._holiday(request, organization_id, holiday_id)
        return _save_holiday(request, organization, holiday, status.HTTP_200_OK)

    def delete(self, request, organization_id, holiday_id):
        organization, holiday = self._holiday(request, organization_id, holiday_id)
        delete_holiday(actor=request.user, organization=organization, holiday=holiday, request=request)
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["organizations"], request=None)
class ClinicNationalHolidaysView(APIView):
    def post(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "settings.holidays_manage")
        created = add_national_holidays(
            actor=request.user, organization=organization, year=timezone.localdate().year, request=request
        )
        return Response({"created": created})


@extend_schema(tags=["organizations"], request=ClinicSetupSerializer)
class ClinicSetupView(APIView):
    """Passos de "Configure sua clínica", só para quem gere a organização."""

    def _organization(self, request, organization_id):
        organization, membership = _get_context(request, organization_id)
        require_capability(membership, "organization.manage_settings")
        return organization

    def get(self, request, organization_id):
        return Response(clinic_setup(self._organization(request, organization_id)))

    def patch(self, request, organization_id):
        organization = self._organization(request, organization_id)
        serializer = ClinicSetupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        update_clinic_setup(
            actor=request.user,
            organization=organization,
            dismissed=serializer.validated_data.get("dismissed"),
            does_not_issue_invoices=serializer.validated_data.get("does_not_issue_invoices"),
            request=request,
        )
        return Response(clinic_setup(organization))
