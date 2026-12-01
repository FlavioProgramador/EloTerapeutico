"""API dos tipos de atendimento, convênios e sugestão de valor."""

from __future__ import annotations

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.organizations.api.catalog import CatalogSerializer, CatalogViewSet
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited
from apps.patients.models import Patient
from apps.scheduling.api.v1.permissions import SchedulingAccessPermission
from apps.scheduling.models import HealthInsurance, InsurancePrice, ServiceType
from apps.scheduling.services.catalogs import insurance_in_use, save_insurance, suggest_session


class ServiceTypeSerializer(CatalogSerializer):
    class Meta:
        model = ServiceType
        fields = ["id", "name", "kind", "duration_minutes", "default_value", "is_system", "is_active"]
        read_only_fields = ["kind", "is_system"]


class InsurancePriceSerializer(serializers.ModelSerializer):
    class Meta:
        model = InsurancePrice
        fields = ["service_type", "amount"]


class HealthInsuranceSerializer(CatalogSerializer):
    prices = InsurancePriceSerializer(many=True, required=False)

    class Meta:
        model = HealthInsurance
        fields = ["id", "name", "is_active", "prices"]

    def validate_prices(self, value):
        ids = [item["service_type"].pk for item in value]
        if len(ids) != len(set(ids)):
            raise serializers.ValidationError("Cada tipo de atendimento só pode ter um valor.")
        organization = self.context["request"].organization
        if any(item["service_type"].organization_id != organization.pk for item in value):
            raise serializers.ValidationError("Tipo de atendimento inválido.")
        return value

    def create(self, validated_data):
        organization = validated_data.pop("organization")
        return save_insurance(instance=None, organization=organization, data=validated_data)

    def update(self, instance, validated_data):
        return save_insurance(instance=instance, organization=instance.organization, data=validated_data)


@extend_schema(tags=["scheduling"])
class ServiceTypeViewSet(CatalogViewSet):
    queryset = ServiceType.objects.all()
    serializer_class = ServiceTypeSerializer
    view_capabilities = ("scheduling.view", "finances.view")
    manage_capability = "settings.service_types_manage"


@extend_schema(tags=["scheduling"])
class HealthInsuranceViewSet(CatalogViewSet):
    queryset = HealthInsurance.objects.prefetch_related("prices")
    serializer_class = HealthInsuranceSerializer
    view_capabilities = ("scheduling.view", "patients.view", "finances.view")
    manage_capability = "settings.insurances_manage"

    def is_in_use(self, instance) -> bool:
        return insurance_in_use(instance)


@extend_schema(tags=["scheduling"], responses=None)
class BookingSuggestionView(APIView):
    """Duração e valor sugeridos para o paciente e o tipo escolhidos."""

    permission_classes = [SchedulingAccessPermission]

    def get(self, request):
        organization, membership = request.organization, request.organization_membership
        params = {
            key: int(value)
            for key in ("patient", "service_type", "therapist")
            if (value := request.query_params.get(key, "")).isdigit()
        }
        patients = Patient.objects.filter(organization=organization)
        therapists = get_user_model().objects.filter(
            organization_memberships__organization=organization,
            organization_memberships__status=OrganizationMembership.Status.ACTIVE,
        )
        if is_limited(membership, "scheduling"):
            # Mesmo recorte do agendamento: só os próprios pacientes e os próprios valores.
            patients = patients.filter(therapist=request.user)
            therapists = therapists.filter(pk=request.user.pk)
        patient = get_object_or_404(patients, pk=params["patient"]) if "patient" in params else None
        types = ServiceType.objects.filter(Q(organization=organization))
        service_type = get_object_or_404(types, pk=params["service_type"]) if "service_type" in params else None
        therapist = therapists.filter(pk=params["therapist"]).first() if "therapist" in params else None
        return Response(
            suggest_session(
                organization=organization, therapist=therapist, patient=patient, service_type=service_type
            )
        )
