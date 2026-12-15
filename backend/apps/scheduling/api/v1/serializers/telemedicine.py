"""Contratos seguros de telemedicina da API v1."""

from rest_framework import serializers

from apps.scheduling.models import TelemedicineInvitation, TelemedicineRoom


class TelemedicineRoomSerializer(serializers.ModelSerializer):
    appointment_start = serializers.DateTimeField(
        source="appointment.start_time",
        read_only=True,
    )
    appointment_end = serializers.DateTimeField(
        source="appointment.end_time",
        read_only=True,
    )
    modality = serializers.CharField(source="appointment.modality", read_only=True)
    appointment_status = serializers.CharField(source="appointment.status", read_only=True)
    patient_name = serializers.CharField(
        source="appointment.patient.display_name",
        read_only=True,
    )
    therapist_name = serializers.CharField(
        source="appointment.therapist.full_name",
        read_only=True,
    )
    is_accessible = serializers.BooleanField(read_only=True)
    invitation_status = serializers.SerializerMethodField()
    active_participants = serializers.SerializerMethodField()
    join_opens_at = serializers.SerializerMethodField()
    patient_entry_closes_at = serializers.SerializerMethodField()

    class Meta:
        model = TelemedicineRoom
        fields = [
            "id",
            "public_id",
            "appointment",
            "appointment_start",
            "appointment_end",
            "modality",
            "appointment_status",
            "patient_name",
            "therapist_name",
            "expires_at",
            "status",
            "is_accessible",
            "e2ee_enabled",
            "started_at",
            "ended_at",
            "patient_joined_at",
            "professional_joined_at",
            "last_participant_left_at",
            "invitation_status",
            "active_participants",
            "join_opens_at",
            "patient_entry_closes_at",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def get_join_opens_at(self, obj):
        from apps.scheduling.services.telemedicine_rooms import join_window

        return join_window(obj, participant="professional")[0]

    def get_patient_entry_closes_at(self, obj):
        """Prazo para o paciente entrar (horário + tolerância)."""

        from apps.scheduling.services.telemedicine_rooms import entry_deadline

        return entry_deadline(obj)

    def get_invitation_status(self, obj):
        invitation = next(
            (
                item
                for item in obj.invitations.all()
                if item.role == TelemedicineInvitation.Role.PATIENT
                and item.revoked_at is None
            ),
            None,
        )
        if invitation is None:
            return {"status": "missing", "expires_at": None, "last_used_at": None}
        return {
            "status": "valid" if invitation.is_valid else "expired",
            "expires_at": invitation.expires_at,
            "last_used_at": invitation.last_used_at,
        }

    def get_active_participants(self, obj):
        return [
            {
                "role": item.role,
                "provider_participant_identity": item.provider_participant_identity,
                "joined_at": item.joined_at,
            }
            for item in obj.participant_sessions.all()
            if item.left_at is None
        ]


class TelemedicineInvitationTokenSerializer(serializers.Serializer):
    token = serializers.CharField(min_length=32, max_length=512, trim_whitespace=True)


class TelemedicineConsentSerializer(TelemedicineInvitationTokenSerializer):
    accepted = serializers.BooleanField()
    responsible_guardian_name = serializers.CharField(
        max_length=180,
        required=False,
        allow_blank=True,
        default="",
    )


class TelemedicineParticipantRemovalSerializer(serializers.Serializer):
    identity = serializers.CharField(min_length=16, max_length=180)


class TelemedicinePublicLeaveSerializer(TelemedicineInvitationTokenSerializer):
    identity = serializers.CharField(min_length=16, max_length=180)


class TelemedicineInvitationSendSerializer(serializers.Serializer):
    channel = serializers.ChoiceField(
        choices=[
            ("email", "E-mail"),
            ("whatsapp_manual", "WhatsApp manual"),
        ],
        default="email",
    )
