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

    def get_telemedicine_status(self, obj):
        telemedicine_room = getattr(obj, "telemedicine_room", None)
        return telemedicine_room.status if telemedicine_room else None

    def get_evolution_id(self, obj):
        evolution = getattr(obj, "evolution", None)
        return evolution.id if evolution else None

    def get_evolution_status(self, obj):
        evolution = getattr(obj, "evolution", None)
        clinical_data = getattr(evolution, "clinical_data", None) if evolution else None
        return clinical_data.status if clinical_data else None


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
        telemedicine_room = getattr(obj, "telemedicine_room", None)
        if telemedicine_room:
            return TelemedicineRoomSerializer(telemedicine_room, context=self.context).data
        return None
