"""Serializers da clínica e dos feriados."""

from __future__ import annotations

import hashlib
import re
from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.core.validators import (
    validate_cpf_or_cnpj,
    validate_professional_registration,
    validate_timezone_name,
)
from apps.organizations.models import ClinicHoliday, ClinicProfile
from apps.users.api.serializers import (
    BRAZIL_STATES,
    PaymentDetailsSerializer,
    _clean_address,
    _format_document,
)


def _document(value: str) -> str:
    digits = re.sub(r"\D", "", value or "")
    if not digits:
        return ""
    try:
        validate_cpf_or_cnpj(digits)
    except DjangoValidationError as exc:
        raise serializers.ValidationError("CPF ou CNPJ inválido.") from exc
    return _format_document(digits)


class OpeningHourSerializer(serializers.Serializer):
    weekday = serializers.IntegerField(min_value=0, max_value=6)
    start = serializers.TimeField(format="%H:%M")
    end = serializers.TimeField(format="%H:%M")

    def validate(self, attrs):
        if attrs["end"] <= attrs["start"]:
            raise serializers.ValidationError("O fechamento deve ser depois da abertura.")
        return attrs


class ClinicSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="organization.name", max_length=160)
    legal_name = serializers.CharField(source="organization.legal_name", max_length=200, allow_blank=True)
    document = serializers.CharField(source="organization.document", max_length=32, allow_blank=True)
    email = serializers.EmailField(source="organization.email", allow_blank=True)
    phone = serializers.CharField(source="organization.phone", max_length=24, allow_blank=True)
    timezone = serializers.CharField(
        source="organization.timezone", max_length=64, validators=[validate_timezone_name]
    )
    opening_hours = serializers.ListField(child=OpeningHourSerializer(), required=False)
    grid_minutes = serializers.ChoiceField(choices=[10, 15, 20, 30, 60], required=False)
    day_start = serializers.TimeField(format="%H:%M", required=False)
    day_end = serializers.TimeField(format="%H:%M", required=False)
    cnae = serializers.CharField(max_length=10, required=False, allow_blank=True)
    has_logo = serializers.SerializerMethodField()
    logo_version = serializers.SerializerMethodField()
    has_bank = serializers.SerializerMethodField()

    class Meta:
        model = ClinicProfile
        fields = [
            "name",
            "legal_name",
            "document",
            "email",
            "phone",
            "timezone",
            "address",
            "tax_regime",
            "municipal_registration",
            "state_registration",
            "cnae",
            "ibge_city_code",
            "opening_hours",
            "grid_minutes",
            "day_start",
            "day_end",
            "alert_conflicts",
            "has_logo",
            "logo_version",
            "has_bank",
        ]

    def get_has_logo(self, obj) -> bool:
        return bool(obj.logo)

    def get_logo_version(self, obj) -> str:
        return hashlib.sha256(obj.logo.name.encode()).hexdigest()[:12] if obj.logo else ""

    def get_has_bank(self, obj) -> bool:
        return bool(obj.pix_key or obj.bank_account)

    def validate_document(self, value):
        return _document(value)

    def validate_address(self, value):
        return _clean_address(value)

    def validate_cnae(self, value):
        digits = re.sub(r"\D", "", value or "")
        if digits and len(digits) != 7:
            raise serializers.ValidationError("O CNAE tem 7 dígitos.")
        return digits

    def validate_ibge_city_code(self, value):
        if value and not re.fullmatch(r"[0-9]{7}", value):
            raise serializers.ValidationError("O código IBGE do município tem 7 dígitos.")
        return value

    def validate_opening_hours(self, value):
        weekdays = [item["weekday"] for item in value]
        if len(weekdays) != len(set(weekdays)):
            raise serializers.ValidationError("Cada dia da semana só pode aparecer uma vez.")
        return [
            {"weekday": item["weekday"], "start": f"{item['start']:%H:%M}", "end": f"{item['end']:%H:%M}"}
            for item in sorted(value, key=lambda item: item["weekday"])
        ]

    def validate(self, attrs):
        start = attrs.get("day_start", getattr(self.instance, "day_start", None))
        end = attrs.get("day_end", getattr(self.instance, "day_end", None))
        if start and end and end <= start:
            raise serializers.ValidationError({"day_end": "O horário final deve ser depois do inicial."})
        return attrs

    def to_representation(self, instance) -> dict[str, Any]:
        # O JSON já guarda os horários como texto "HH:MM".
        fields = dict(super().to_representation(_WithoutHours(instance)))
        return {**fields, "opening_hours": instance.opening_hours}

    def flat_data(self) -> dict[str, Any]:
        data = dict(self.validated_data)
        data.update(data.pop("organization", {}))
        return data


class _WithoutHours:
    def __init__(self, profile: ClinicProfile) -> None:
        self._profile = profile
        self.opening_hours: list = []

    def __getattr__(self, name: str) -> Any:
        return getattr(self._profile, name)


class ClinicBankSerializer(PaymentDetailsSerializer):
    """Mesmas regras dos recebimentos do profissional, gravadas na clínica."""

    class Meta(PaymentDetailsSerializer.Meta):
        model = ClinicProfile


class ClinicProfessionalSerializer(serializers.Serializer):
    council_type = serializers.CharField(max_length=20, required=False, allow_blank=True)
    crp_number = serializers.CharField(
        max_length=24, required=False, allow_blank=True, validators=[validate_professional_registration]
    )
    council_region = serializers.CharField(max_length=2, required=False, allow_blank=True)
    cpf = serializers.CharField(max_length=14, required=False, allow_blank=True)

    def validate_council_region(self, value):
        value = value.upper()
        if value and value not in BRAZIL_STATES:
            raise serializers.ValidationError("UF inválida.")
        return value

    def validate_cpf(self, value):
        if value and len(re.sub(r"\D", "", value)) != 11:
            raise serializers.ValidationError("Informe um CPF.")
        return _document(value)


class ClinicHolidaySerializer(serializers.ModelSerializer):
    class Meta:
        model = ClinicHoliday
        fields = ["id", "name", "date", "repeats_yearly", "alert_on_booking", "is_closed"]


class ClinicSetupSerializer(serializers.Serializer):
    # Nulo: campo ausente no pedido (formulários HTML mandariam False).
    dismissed = serializers.BooleanField(required=False, allow_null=True, default=None)
    does_not_issue_invoices = serializers.BooleanField(required=False, allow_null=True, default=None)
