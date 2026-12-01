"""Cadastro mínimo do paciente para cargos administrativos."""

from __future__ import annotations

from rest_framework import serializers

from apps.patients.models import Patient


class AdministrativePatientSerializer(serializers.ModelSerializer):
    """Dados mínimos para recepção, financeiro e perfis somente leitura."""

    therapist_name = serializers.CharField(source="therapist.full_name", read_only=True)
    # Nome de tratamento (social, quando houver), que a lista usa no avatar e na linha.
    display_name = serializers.CharField(read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = Patient
        fields = [
            "id",
            "full_name",
            "display_name",
            "email",
            "phone",
            "whatsapp",
            "status",
            "status_display",
            "therapist_name",
            "is_active",
            # O financeiro gera cobranças a partir do valor da ficha.
            "session_value",
        ]
        read_only_fields = fields
