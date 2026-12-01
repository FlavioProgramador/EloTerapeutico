"""Serializers de nota fiscal e Receita Saúde."""

from __future__ import annotations

from django.utils import timezone
from rest_framework import serializers

from apps.finances.api.v1.serializers.payouts import MonthField
from apps.finances.models import FiscalSettings, ReceitaSaudeSettings
from apps.finances.services.carne_leao import OCCUPATIONS


class FiscalSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = FiscalSettings
        fields = ["enabled", "service_item", "national_code", "municipal_code", "iss_rate", "description"]


class FiscalMonthSerializer(serializers.Serializer):
    month = MonthField()


class InvoiceSerializer(serializers.Serializer):
    number = serializers.CharField(max_length=50)
    issued_on = serializers.DateField()
    link = serializers.URLField(max_length=500, required=False, allow_blank=True, default="")

    def validate_issued_on(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError("A data de emissão não pode ser no futuro.")
        return value

    def validate_link(self, value):
        if value and not value.lower().startswith("https://"):
            raise serializers.ValidationError("Use um link que comece com https://.")
        return value


class InvoiceFileSerializer(serializers.Serializer):
    file = serializers.FileField()


class ReceitaSaudeSerializer(serializers.ModelSerializer):
    occupation = serializers.ChoiceField(choices=list(OCCUPATIONS.items()), required=False)

    class Meta:
        model = ReceitaSaudeSettings
        fields = ["enabled", "occupation"]


class CarneLeaoConfirmSerializer(FiscalMonthSerializer):
    transactions = serializers.ListField(
        child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=1000
    )
