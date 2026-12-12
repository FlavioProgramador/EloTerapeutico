from rest_framework import serializers

from apps.scheduling.models import Appointment, TelemedicineRoom

from .summary import (
    AppointmentReminderSerializer,
    PatientSummarySerializer,
    TelemedicineRoomSerializer,
    TherapistSummarySerializer,
)


class AppointmentListSerializer(serializers.ModelSerializer):
    patient_name = serializers.CharField(source="patient.display_name", read_only=True)
    therapist_name = serializers.CharField(source="therapist.full_name", read_only=True)
    room_name = serializers.CharField(source="room.name", read_only=True, allow_null=True)
    room_color = serializers.CharField(source="room.color", read_only=True, default="")
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    modality_display = serializers.CharField(source="get_modality_display", read_only=True)
    type_display = serializers.CharField(source="type_label", read_only=True)
    telemedicine_status = serializers.SerializerMethodField()
    evolution_id = serializers.SerializerMethodField()
    evolution_status = serializers.SerializerMethodField()
    patient_response_display = serializers.CharField(source="get_patient_response_display", read_only=True)

    class Meta:
        model = Appointment
        fields = [
            "id",
            "patient_response",
            "patient_response_display",
            "patient_response_at",
            "patient_response_note",
            "patient",
            "patient_name",
            "therapist",
            "therapist_name",
            "start_time",
            "end_time",
            "duration_minutes",
            "duration_display",
            "status",
            "status_display",
            "modality",
            "modality_display",
            "appointment_type",
            "service_type",
            "type_display",
            "room",
            "room_name",
            "room_color",
            "session_value",
            "is_recurring",
            "recurrence",
            "package",
            "telemedicine_status",
            "evolution_id",
            "evolution_status",
        ]

    def _get_telemedicine_room(self, obj):
        if not hasattr(obj, "_cached_telemedicine_room"):
            try:
                obj._cached_telemedicine_room = obj.telemedicine_room
            except TelemedicineRoom.DoesNotExist:
                obj._cached_telemedicine_room = None
        return obj._cached_telemedicine_room

    def _get_evolution(self, obj):
        if not hasattr(obj, "_cached_evolution"):
            try:
                obj._cached_evolution = obj.evolution
            except Exception:
                obj._cached_evolution = None
        return obj._cached_evolution

    def get_telemedicine_status(self, obj):
        room = self._get_telemedicine_room(obj)
        return room.status if room else None

    def get_evolution_id(self, obj):
        evolution = self._get_evolution(obj)
        return evolution.id if evolution else None

    def get_evolution_status(self, obj):
        evolution = self._get_evolution(obj)
        if not evolution:
            return None
        try:
            return evolution.clinical_data.status
        except Exception:
            return None


class AppointmentDetailSerializer(AppointmentListSerializer):
    patient_data = PatientSummarySerializer(source="patient", read_only=True)
    therapist_data = TherapistSummarySerializer(source="therapist", read_only=True)
    participant_data = PatientSummarySerializer(source="participants", many=True, read_only=True)
    reminders = AppointmentReminderSerializer(many=True, read_only=True)
    telemedicine = serializers.SerializerMethodField()

    class Meta(AppointmentListSerializer.Meta):
        fields = AppointmentListSerializer.Meta.fields + [
            "patient_data",
            "therapist_data",
            "participant_data",
            "notes",
            "cancellation_reason",
            "origin",
            "parent_appointment",
            "reminders",
            "telemedicine",
            "created_at",
            "updated_at",
        ]

    def get_telemedicine(self, obj):
        try:
            return TelemedicineRoomSerializer(obj.telemedicine_room, context=self.context).data
        except TelemedicineRoom.DoesNotExist:
            return None
