"""Lista de espera da agenda: cadastro, quem combina com um horário e oferta de vaga."""

from __future__ import annotations

from decimal import Decimal

from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.dateparse import parse_datetime
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.core.api.pagination import StandardResultsPagination
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited
from apps.patients.models import Patient
from apps.scheduling.api.v1.permissions import SchedulingAccessPermission
from apps.scheduling.models import Appointment, WaitlistEntry
from apps.scheduling.services.waitlist import entries_visible_to, matching_entries, offer_slot
from apps.users.models import User


class WaitlistEntrySerializer(serializers.ModelSerializer):
    patient = serializers.PrimaryKeyRelatedField(queryset=Patient.objects.all())
    therapist = serializers.PrimaryKeyRelatedField(queryset=User.objects.all(), allow_null=True, required=False)
    patient_name = serializers.CharField(source="patient.display_name", read_only=True)
    therapist_name = serializers.CharField(source="therapist.full_name", read_only=True, default="")
    period_display = serializers.CharField(source="get_period_display", read_only=True)
    modality_display = serializers.CharField(source="get_modality_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    weekdays = serializers.ListField(child=serializers.IntegerField(min_value=0, max_value=6), required=False)
    last_offer = serializers.SerializerMethodField()

    class Meta:
        model = WaitlistEntry
        fields = [
            "id",
            "patient",
            "patient_name",
            "therapist",
            "therapist_name",
            "weekdays",
            "period",
            "period_display",
            "modality",
            "modality_display",
            "notes",
            "status",
            "status_display",
            "appointment",
            "last_offer",
            "created_at",
        ]
        read_only_fields = ["status", "appointment", "created_at"]

    def get_last_offer(self, entry):
        offer = next(iter(entry.offers.all()), None)
        if offer is None:
            return None
        return {
            "id": offer.pk,
            "status": offer.status,
            "status_display": offer.get_status_display(),
            "start_time": offer.start_time,
            "created_at": offer.created_at,
        }

    def validate_weekdays(self, value):
        return sorted(set(value))

    def validate(self, attrs):
        request = self.context["request"]
        organization = request.organization
        membership = request.organization_membership
        patient = attrs.get("patient") or getattr(self.instance, "patient", None)
        therapist = attrs.get("therapist", getattr(self.instance, "therapist", None))
        if patient is None or patient.organization_id != organization.pk:
            raise ValidationError({"patient": "Paciente não encontrado nesta organização."})
        if therapist is not None and not OrganizationMembership.objects.filter(
            organization=organization, user=therapist, status=OrganizationMembership.Status.ACTIVE
        ).exists():
            raise ValidationError({"therapist": "O profissional não pertence à organização."})
        if is_limited(membership, "scheduling"):
            if patient.therapist_id != request.user.pk:
                raise ValidationError({"patient": "Paciente não encontrado nesta organização."})
            if therapist is not None and therapist.pk != request.user.pk:
                raise ValidationError({"therapist": "Você só pode pôr pacientes na sua própria lista."})
        return attrs


class OfferSerializer(serializers.Serializer):
    start_time = serializers.DateTimeField()
    end_time = serializers.DateTimeField()
    therapist = serializers.PrimaryKeyRelatedField(queryset=User.objects.all())
    modality = serializers.ChoiceField(choices=Appointment.Modality.choices, required=False)
    session_value = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0"), required=False)


class WaitlistEntryViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    permission_classes = [SchedulingAccessPermission]
    pagination_class = StandardResultsPagination
    serializer_class = WaitlistEntrySerializer

    def get_queryset(self):
        queryset = entries_visible_to(
            organization=self.request.organization,
            membership=self.request.organization_membership,
            user=self.request.user,
        ).prefetch_related("offers")
        wanted = self.request.query_params.get("status", WaitlistEntry.Status.WAITING)
        if wanted != "all":
            queryset = queryset.filter(status=wanted)
        return queryset

    def perform_create(self, serializer):
        serializer.save(organization=self.request.organization, created_by=self.request.user)

    def perform_destroy(self, instance):
        # Sai da lista sem apagar o histórico de ofertas.
        instance.status = WaitlistEntry.Status.REMOVED
        instance.save(update_fields=["status", "updated_at"])

    def _slot(self, data):
        start = parse_datetime(str(data.get("start_time") or ""))
        end = parse_datetime(str(data.get("end_time") or ""))
        if start is None or end is None or end <= start:
            raise ValidationError({"start_time": "Informe início e fim válidos."})
        return start, end

    def _therapist(self, therapist_id):
        membership = self.request.organization_membership
        if is_limited(membership, "scheduling"):
            return self.request.user
        member = (
            OrganizationMembership.objects.select_related("user")
            .filter(
                organization=self.request.organization,
                user_id=therapist_id,
                status=OrganizationMembership.Status.ACTIVE,
            )
            .first()
        )
        if member is None:
            raise ValidationError({"therapist": "Escolha um profissional da equipe."})
        return member.user

    @action(detail=False, methods=["get"])
    def matches(self, request):
        """Quem está na lista e combina com o horário livre, na ordem de chegada."""

        start, end = self._slot(request.query_params)
        therapist = self._therapist(request.query_params.get("therapist"))
        entries = matching_entries(
            organization=request.organization,
            membership=request.organization_membership,
            user=request.user,
            start=start,
            end=end,
            therapist=therapist,
            modality=request.query_params.get("modality", ""),
        )
        data = WaitlistEntrySerializer(entries, many=True, context={"request": request}).data
        return Response({"count": len(data), "results": data})

    @action(detail=True, methods=["post"])
    def offer(self, request, pk=None):
        entry = self.get_object()
        payload = OfferSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        therapist = self._therapist(data["therapist"].pk)
        session_value = data.get("session_value")
        if session_value is None:
            session_value = entry.patient.session_value or Decimal("0")
        try:
            offer, link, email_sent = offer_slot(
                actor=request.user,
                organization=request.organization,
                entry=entry,
                start=data["start_time"],
                end=data["end_time"],
                therapist=therapist,
                modality=data.get("modality") or entry.modality or Appointment.Modality.IN_PERSON,
                session_value=session_value,
            )
        except DjangoValidationError as exc:
            raise ValidationError({"detail": exc.messages[0]}) from exc
        return Response(
            {
                "id": offer.pk,
                "status": offer.status,
                "link": link,
                "email_sent": email_sent,
                "patient_phone": entry.patient.whatsapp or entry.patient.phone or "",
            },
            status=status.HTTP_201_CREATED,
        )


__all__ = ["WaitlistEntryViewSet"]
