"""Validação do cadastro enviado pelo paciente pelo link público."""

from __future__ import annotations

import re
from datetime import date

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from apps.core.validators import validate_cpf
from apps.patients.models import Patient
from apps.patients.services.registration import CONSENT_VERSION

UF_CHOICES = ("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO").split()
MAX_AGE_YEARS = 120


def _digits(value: str) -> str:
    return re.sub(r"\D", "", value or "")


def _clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").strip())


def _cpf(value: str) -> str:
    digits = _digits(value)
    if not digits:
        return ""
    try:
        validate_cpf(digits)
    except DjangoValidationError as exc:
        raise serializers.ValidationError("Informe um CPF válido.") from exc
    return digits


def _phone(value: str) -> str:
    digits = _digits(value)
    if not digits:
        return ""
    valid = len(digits) in (10, 11) and int(digits[:2]) >= 11 and (len(digits) == 10 or digits[2] == "9")
    if not valid:
        raise serializers.ValidationError("Informe um telefone com DDD, por exemplo (11) 91234-5678.")
    return digits


def age_on(birth_date: date, today: date) -> int:
    return today.year - birth_date.year - ((today.month, today.day) < (birth_date.month, birth_date.day))


class RegistrationTokenSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=128, trim_whitespace=True)


class RegistrationAddressSerializer(serializers.Serializer):
    zip_code = serializers.CharField(max_length=9)
    street = serializers.CharField(max_length=160)
    number = serializers.CharField(max_length=20)
    complement = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    neighborhood = serializers.CharField(max_length=120)
    city = serializers.CharField(max_length=120)
    state = serializers.CharField(max_length=2)

    def validate_zip_code(self, value):
        digits = _digits(value)
        if len(digits) != 8:
            raise serializers.ValidationError("Informe um CEP com 8 dígitos.")
        return digits

    def validate_state(self, value):
        uf = (value or "").strip().upper()
        if uf not in UF_CHOICES:
            raise serializers.ValidationError("Selecione uma UF válida.")
        return uf

    def validate(self, attrs):
        return {key: _clean_text(value) if isinstance(value, str) else value for key, value in attrs.items()}


class PublicRegistrationSerializer(serializers.Serializer):
    token = serializers.CharField(max_length=128)

    full_name = serializers.CharField(min_length=3, max_length=255)
    social_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    birth_date = serializers.DateField()
    cpf = serializers.CharField(max_length=14, required=False, allow_blank=True, default="")
    rg = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")
    gender = serializers.ChoiceField(choices=Patient.Gender.choices, required=False, allow_blank=True, default="")
    marital_status = serializers.ChoiceField(
        choices=Patient.MaritalStatus.choices, required=False, allow_blank=True, default=""
    )
    profession = serializers.CharField(max_length=160, required=False, allow_blank=True, default="")

    email = serializers.EmailField(max_length=254, required=False, allow_blank=True, default="")
    phone = serializers.CharField(max_length=20)
    whatsapp = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")

    address = RegistrationAddressSerializer()

    guardian_name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    guardian_relationship = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    guardian_cpf = serializers.CharField(max_length=14, required=False, allow_blank=True, default="")
    guardian_phone = serializers.CharField(max_length=20, required=False, allow_blank=True, default="")
    guardian_email = serializers.EmailField(max_length=254, required=False, allow_blank=True, default="")

    emergency_contact_name = serializers.CharField(max_length=255)
    emergency_contact_relationship = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    emergency_contact_phone = serializers.CharField(max_length=20)

    consent_accepted = serializers.BooleanField()
    consent_version = serializers.CharField(max_length=40)

    def validate_birth_date(self, value):
        today = date.today()
        if value > today:
            raise serializers.ValidationError("A data de nascimento não pode estar no futuro.")
        if age_on(value, today) > MAX_AGE_YEARS:
            raise serializers.ValidationError("Confira a data de nascimento.")
        return value

    def validate_cpf(self, value):
        return _cpf(value)

    def validate_guardian_cpf(self, value):
        return _cpf(value)

    def validate_phone(self, value):
        digits = _phone(value)
        if not digits:
            raise serializers.ValidationError("Informe um telefone para contato.")
        return digits

    def validate_whatsapp(self, value):
        return _phone(value)

    def validate_guardian_phone(self, value):
        return _phone(value)

    def validate_emergency_contact_phone(self, value):
        digits = _phone(value)
        if not digits:
            raise serializers.ValidationError("Informe o telefone do contato de emergência.")
        return digits

    def validate_consent_accepted(self, value):
        if value is not True:
            raise serializers.ValidationError("É preciso aceitar o termo para enviar o cadastro.")
        return value

    def validate_consent_version(self, value):
        if value != CONSENT_VERSION:
            raise serializers.ValidationError("O termo foi atualizado. Recarregue a página e leia novamente.")
        return value

    def validate(self, attrs):
        errors: dict[str, str] = {}
        minor = age_on(attrs["birth_date"], date.today()) < 18
        if minor:
            for key, message in (
                ("guardian_name", "Informe o nome do responsável legal."),
                ("guardian_relationship", "Informe o parentesco do responsável."),
                ("guardian_cpf", "Informe o CPF do responsável legal."),
                ("guardian_phone", "Informe o telefone do responsável legal."),
            ):
                if not attrs.get(key):
                    errors[key] = message
        elif not attrs.get("cpf"):
            errors["cpf"] = "Informe seu CPF."
        if attrs.get("cpf") and attrs.get("cpf") == attrs.get("guardian_cpf"):
            errors["guardian_cpf"] = "O CPF do responsável deve ser diferente do CPF do paciente."
        if errors:
            raise serializers.ValidationError(errors)
        if not minor:
            for key in ("guardian_name", "guardian_relationship", "guardian_cpf", "guardian_phone", "guardian_email"):
                attrs[key] = ""
        for key, value in list(attrs.items()):
            if isinstance(value, str) and key not in {"token"}:
                attrs[key] = _clean_text(value)
        return attrs

    def patient_data(self) -> dict:
        """Só os campos do cadastro; token e consentimento ficam de fora."""

        data = dict(self.validated_data)
        for key in ("token", "consent_accepted", "consent_version"):
            data.pop(key, None)
        data["birth_date"] = data["birth_date"].isoformat()
        data["address"] = dict(data["address"])
        return data
