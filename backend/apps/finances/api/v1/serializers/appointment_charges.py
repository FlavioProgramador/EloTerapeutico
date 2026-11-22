"""Serializers de geração de cobranças por consulta."""

from rest_framework import serializers


class AppointmentChargeGenerationSerializer(serializers.Serializer):
    appointment_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), allow_empty=False
    )
    due_date = serializers.DateField()
    value_source = serializers.ChoiceField(
        choices=["session", "patient"],
        default="session",
        help_text="session: valor gravado na sessão; patient: valor de referência da ficha.",
    )
    payment_link = serializers.URLField(required=False, allow_blank=True, default="")
    notes = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=500, trim_whitespace=True
    )

    def validate_appointment_ids(self, values):
        if len(values) != len(set(values)):
            raise serializers.ValidationError(
                "Não repita consultas na mesma solicitação."
            )
        return values
