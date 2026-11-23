from rest_framework import serializers

from apps.patients.api.serializers.dashboard_serializers import PatientDashboardSerializer


class PatientReferenceListSerializer(PatientDashboardSerializer):
    """Listagem principal para papéis clínicos (os administrativos usam outro serializer)."""

    # Sessões realizadas sem evolução registrada; só existe na listagem.
    pending_evolutions = serializers.IntegerField(read_only=True, default=0)

    class Meta(PatientDashboardSerializer.Meta):
        fields = [
            *PatientDashboardSerializer.Meta.fields,
            "birth_date",
            "reminders_enabled",
            # Valor de referência usado ao gerar cobranças pela ficha.
            "session_value",
            "pending_evolutions",
        ]
        read_only_fields = fields
