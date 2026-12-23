"""Serializers de autenticação, perfil, sessões e horários de atendimento."""

import hashlib
import re
import secrets
from decimal import Decimal

from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db.models import Model
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import serializers
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.utils import get_md5_hash_password

from apps.core.validators import validate_cpf_or_cnpj, validate_timezone_name

from ..models import AuthSession, PracticeSettings, User, WorkingHours
from ..services.email_verification import mark_verified
from ..services.sessions import (
    issue_token_pair,
    revoke_all_user_sessions,
    rotate_refresh_token,
)

_INVALID_CREDENTIALS_MESSAGE = "E-mail ou senha incorretos."
_INVALID_TOKEN_MESSAGE = "Token inválido ou expirado."  # nosec B105 -- mensagem pública, não credencial


def _validate_password_strength(password: str, *, user=None, field: str = "password") -> None:
    try:
        validate_password(password, user=user)
    except DjangoValidationError as exc:
        raise serializers.ValidationError({field: exc.messages}) from exc


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(
        write_only=True,
        min_length=8,
        style={"input_type": "password"},
    )
    password_confirm = serializers.CharField(
        write_only=True,
        style={"input_type": "password"},
    )

    class Meta:
        model = User
        fields = [
            "email",
            "full_name",
            "password",
            "password_confirm",
            "crp_number",
            "specialty",
            "phone",
        ]

    def validate(self, attrs):
        password_confirm = attrs.pop("password_confirm")
        if attrs["password"] != password_confirm:
            raise serializers.ValidationError(
                {"password_confirm": "As senhas não conferem."}  # nosec B105 -- mensagem de validação
            )

        candidate_user = User(
            email=attrs.get("email", ""),
            full_name=attrs.get("full_name", ""),
        )
        _validate_password_strength(attrs["password"], user=candidate_user)
        return attrs

    def create(self, validated_data):
        return User.objects.create_user(**validated_data)


class SocialRegisterSerializer(serializers.ModelSerializer):
    """Cadastro vindo de Google/Microsoft: mesmos campos e validações, sem senha."""

    class Meta:
        model = User
        fields = ["email", "full_name", "crp_number", "specialty", "phone"]

    def create(self, validated_data):
        return User.objects.create_user(password=None, **validated_data)


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(
        write_only=True,
        style={"input_type": "password"},
    )

    def validate(self, attrs):
        email = attrs["email"]
        password = attrs["password"]

        try:
            user = User.objects.get(email=email)
        except User.DoesNotExist:
            User().set_password(password)
            raise serializers.ValidationError(_INVALID_CREDENTIALS_MESSAGE)

        password_is_valid = user.check_password(password)
        if user.is_locked():
            raise serializers.ValidationError(_INVALID_CREDENTIALS_MESSAGE)

        if not password_is_valid:
            user.failed_login_attempts += 1
            if user.failed_login_attempts >= 5:
                user.lock_account(minutes=30)
            else:
                user.save(update_fields=["failed_login_attempts"])
            raise serializers.ValidationError(_INVALID_CREDENTIALS_MESSAGE)

        if not user.is_active:
            raise serializers.ValidationError(_INVALID_CREDENTIALS_MESSAGE)

        user.reset_login_attempts()
        attrs["user"] = user
        return attrs

    def create(self, validated_data):
        user = validated_data["user"]
        from ..services import mfa

        if mfa.is_enabled(user):
            # Senha certa, mas a sessão só sai com o código do app autenticador.
            return mfa.challenge_response(user)
        tokens = issue_token_pair(
            user=user,
            request=self.context.get("request"),
        )
        return {
            **tokens,
            "user": UserProfileSerializer(user).data,
        }


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True)
    new_password = serializers.CharField(write_only=True, min_length=8)
    new_password_confirm = serializers.CharField(write_only=True)

    def validate_current_password(self, value):
        user = self.context["request"].user
        if not user.check_password(value):
            raise serializers.ValidationError("Senha atual incorreta.")
        return value

    def validate(self, attrs):
        if attrs["new_password"] != attrs["new_password_confirm"]:
            raise serializers.ValidationError(
                {"new_password_confirm": "As novas senhas não conferem."}  # nosec B105 -- mensagem de validação
            )
        _validate_password_strength(
            attrs["new_password"],
            user=self.context["request"].user,
            field="new_password",
        )
        return attrs

    def save(self):
        user = self.context["request"].user
        user.set_password(self.validated_data["new_password"])
        user.save(update_fields=["password"])
        revoke_all_user_sessions(user=user, reason="password_changed")
        return user


class UserProfileSerializer(serializers.ModelSerializer):
    email_verified = serializers.SerializerMethodField()
    has_avatar = serializers.SerializerMethodField()
    avatar_version = serializers.SerializerMethodField()

    def get_email_verified(self, obj) -> bool:
        return obj.email_verified_at is not None

    def get_has_avatar(self, obj) -> bool:
        return bool(obj.avatar)

    def get_avatar_version(self, obj) -> str:
        # Muda quando a foto muda; o caminho do arquivo privado não é exposto.
        return hashlib.sha256(obj.avatar.name.encode()).hexdigest()[:12] if obj.avatar else ""

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "full_name",
            "display_name",
            "profession",
            "role",
            "specialty",
            "council_type",
            "crp_number",
            "therapeutic_approach",
            "bio",
            "phone",
            "has_avatar",
            "avatar_version",
            "clinic_name",
            "professional_address",
            "default_session_duration",
            "default_session_value",
            "default_modality",
            "timezone",
            "language",
            "date_format",
            "time_format",
            "date_joined",
            "last_login",
            "email_verified",
        ]
        read_only_fields = ["id", "email", "date_joined", "last_login", "role"]


class UserProfileUpdateSerializer(serializers.ModelSerializer):
    default_session_value = serializers.DecimalField(
        max_digits=8,
        decimal_places=2,
        min_value=Decimal("0"),
        max_value=Decimal("999999.99"),
        required=False,
    )
    timezone = serializers.CharField(max_length=64, required=False, validators=[validate_timezone_name])

    class Meta:
        model = User
        fields = [
            "full_name",
            "display_name",
            "profession",
            "specialty",
            "council_type",
            "crp_number",
            "therapeutic_approach",
            "bio",
            "phone",
            "clinic_name",
            "professional_address",
            "default_session_duration",
            "default_session_value",
            "default_modality",
            "timezone",
            "language",
            "date_format",
            "time_format",
        ]

    def validate_default_session_duration(self, value):
        if value < 15 or value > 240:
            raise serializers.ValidationError("A duração deve estar entre 15 e 240 minutos.")
        return value

    def validate_full_name(self, value):
        value = value.strip()
        if len(value) < 3:
            raise serializers.ValidationError("Informe o nome completo.")
        return value

    def validate_council_type(self, value):
        value = value.strip().upper()
        if value and not re.fullmatch(r"[A-Z]{2,12}", value):
            raise serializers.ValidationError("Use a sigla do conselho, como CRP ou CRM.")
        return value

    def validate_crp_number(self, value):
        return value.strip()

    def validate_bio(self, value):
        return _limit_text(value, 2000, "A apresentação")

    def validate_professional_address(self, value):
        return _clean_address(value)


class PracticeSettingsSerializer(serializers.ModelSerializer):
    clinic_name = serializers.CharField(max_length=160, required=False, allow_blank=True, source="user.clinic_name")
    has_logo = serializers.SerializerMethodField()
    logo_version = serializers.SerializerMethodField()
    document = serializers.CharField(max_length=32, required=False, allow_blank=True)
    timezone = serializers.CharField(max_length=64, required=False, validators=[validate_timezone_name])
    late_cancellation_fee_percent = serializers.IntegerField(min_value=0, max_value=100, required=False)
    no_show_fee_percent = serializers.IntegerField(min_value=0, max_value=100, required=False)

    def get_has_logo(self, obj) -> bool:
        return bool(obj.logo)

    def get_logo_version(self, obj) -> str:
        return hashlib.sha256(obj.logo.name.encode()).hexdigest()[:12] if obj.logo else ""

    def validate_document(self, value):
        digits = re.sub(r"\D", "", value or "")
        if not digits:
            return ""
        try:
            validate_cpf_or_cnpj(digits)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc
        return _format_document(digits)

    def validate_address(self, value):
        return _clean_address(value)

    def validate_cancellation_policy(self, value):
        return _limit_text(value, 2000, "A política de cancelamento")

    def validate_no_show_policy(self, value):
        return _limit_text(value, 2000, "A política de faltas")

    class Meta:
        model = PracticeSettings
        fields = [
            "trade_name",
            "document",
            "phone",
            "email",
            "address",
            "timezone",
            "currency",
            "appointment_interval_minutes",
            "minimum_booking_notice_hours",
            "cancellation_notice_hours",
            "allow_overbooking",
            "consider_holidays",
            "reminders_enabled",
            "reminder_minutes",
            "internal_communications_enabled",
            "message_preview_enabled",
            "auto_mark_read",
            "mentions_enabled",
            "notify_mentions",
            "quiet_hours_enabled",
            "quiet_hours_start",
            "quiet_hours_end",
            "communication_policy",
            "updated_at",
            # Configurações: identidade e políticas. Dados de pagamento ficam em
            # PaymentDetailsSerializer, com permissão própria.
            "clinic_name",
            "has_logo",
            "logo_version",
            "cancellation_policy",
            "no_show_policy",
            "charge_late_cancellation",
            "late_cancellation_fee_percent",
            "charge_no_show",
            "no_show_fee_percent",
        ]
        read_only_fields = ["updated_at", "has_logo", "logo_version"]

    def validate(self, attrs):
        enabled = attrs.get("quiet_hours_enabled", getattr(self.instance, "quiet_hours_enabled", False))
        start = attrs.get("quiet_hours_start", getattr(self.instance, "quiet_hours_start", None))
        end = attrs.get("quiet_hours_end", getattr(self.instance, "quiet_hours_end", None))
        if enabled and (start is None or end is None):
            raise serializers.ValidationError({"quiet_hours_start": "Informe o início e o fim do horário de silêncio."})
        return attrs

    def validate_appointment_interval_minutes(self, value):
        if value > 180:
            raise serializers.ValidationError("O intervalo não pode ultrapassar 180 minutos.")
        return value

    def validate_reminder_minutes(self, value):
        if value > 43200:
            raise serializers.ValidationError("A antecedência não pode ultrapassar 30 dias.")
        return value


ADDRESS_KEYS = ("zip_code", "street", "number", "complement", "district", "city", "state")
BRAZIL_STATES = frozenset(
    "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split()
)


def _limit_text(value: str, limit: int, label: str) -> str:
    if len(value or "") > limit:
        raise serializers.ValidationError(f"{label} pode ter até {limit} caracteres.")
    return value


def _format_document(digits: str) -> str:
    if len(digits) == 11:
        return f"{digits[:3]}.{digits[3:6]}.{digits[6:9]}-{digits[9:]}"
    return f"{digits[:2]}.{digits[2:5]}.{digits[5:8]}/{digits[8:12]}-{digits[12:]}"


def _clean_address(value):
    """Endereço estruturado: só chaves conhecidas, texto curto, CEP e UF válidos."""

    if value in (None, ""):
        return {}
    if not isinstance(value, dict):
        raise serializers.ValidationError("Endereço inválido.")
    if set(value) - set(ADDRESS_KEYS):
        raise serializers.ValidationError("Endereço com campos desconhecidos.")
    cleaned: dict[str, str] = {}
    for key in ADDRESS_KEYS:
        raw = value.get(key) or ""
        if not isinstance(raw, str):
            raise serializers.ValidationError("Endereço inválido.")
        raw = raw.strip()
        if len(raw) > 120:
            raise serializers.ValidationError("Cada campo do endereço pode ter até 120 caracteres.")
        if raw:
            cleaned[key] = raw
    zip_digits = re.sub(r"\D", "", cleaned.get("zip_code", ""))
    if zip_digits:
        if len(zip_digits) != 8:
            raise serializers.ValidationError("CEP deve ter 8 dígitos.")
        cleaned["zip_code"] = f"{zip_digits[:5]}-{zip_digits[5:]}"
    state = cleaned.get("state", "").upper()
    if state:
        if state not in BRAZIL_STATES:
            raise serializers.ValidationError("UF inválida.")
        cleaned["state"] = state
    return cleaned


def _normalize_pix_key(key_type: str, key: str) -> str:
    key = key.strip()
    digits = re.sub(r"\D", "", key)
    if key_type in ("cpf", "cnpj"):
        expected = 11 if key_type == "cpf" else 14
        if len(digits) != expected:
            raise serializers.ValidationError({"pix_key": f"A chave não é um {key_type.upper()} válido."})
        try:
            validate_cpf_or_cnpj(digits)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"pix_key": exc.messages}) from exc
        return digits
    if key_type == "email":
        try:
            serializers.EmailField().run_validation(key)
        except serializers.ValidationError as exc:
            raise serializers.ValidationError({"pix_key": "E-mail inválido."}) from exc
        return key.lower()
    if key_type == "phone":
        if len(digits) == 13 and digits.startswith("55"):
            digits = digits[2:]
        if len(digits) not in (10, 11):
            raise serializers.ValidationError({"pix_key": "Telefone inválido. Use DDD e número."})
        return f"+55{digits}"
    if key_type == "random":
        if not re.fullmatch(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", key):
            raise serializers.ValidationError({"pix_key": "Chave aleatória inválida."})
        return key.lower()
    raise serializers.ValidationError({"pix_key_type": "Tipo de chave PIX inválido."})


class PaymentDetailsSerializer(serializers.ModelSerializer):
    """Chave PIX e dados bancários. Valores sensíveis: nunca vão para logs."""

    pix_key = serializers.CharField(max_length=140, required=False, allow_blank=True)
    bank_agency = serializers.CharField(max_length=10, required=False, allow_blank=True)
    bank_account = serializers.CharField(max_length=20, required=False, allow_blank=True)
    account_holder_document = serializers.CharField(max_length=20, required=False, allow_blank=True)

    class Meta:
        model: type[Model] = PracticeSettings
        fields = [
            "pix_key_type",
            "pix_key",
            "bank_code",
            "bank_name",
            "bank_agency",
            "bank_account",
            "bank_account_type",
            "account_holder_name",
            "account_holder_document",
            "payment_instructions",
        ]

    def validate_bank_code(self, value):
        value = value.strip()
        if value and not re.fullmatch(r"\d{3}", value):
            raise serializers.ValidationError("O código do banco tem 3 dígitos (ex.: 001).")
        return value

    def validate_bank_agency(self, value):
        value = value.strip()
        if value and not re.fullmatch(r"\d{1,5}(-[0-9Xx])?", value):
            raise serializers.ValidationError("Agência inválida. Use números e, se houver, o dígito (ex.: 1234-5).")
        return value

    def validate_bank_account(self, value):
        value = value.strip()
        if value and not re.fullmatch(r"\d{1,13}(-[0-9Xx])?", value):
            raise serializers.ValidationError("Conta inválida. Use números e o dígito (ex.: 12345-6).")
        return value

    def validate_account_holder_document(self, value):
        digits = re.sub(r"\D", "", value or "")
        if not digits:
            return ""
        try:
            validate_cpf_or_cnpj(digits)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc
        return _format_document(digits)

    def validate_payment_instructions(self, value):
        return _limit_text(value, 1000, "As instruções de pagamento")

    def validate(self, attrs):
        key_type = attrs.get("pix_key_type", getattr(self.instance, "pix_key_type", ""))
        key = attrs.get("pix_key", getattr(self.instance, "pix_key", ""))
        if key and not key_type:
            raise serializers.ValidationError({"pix_key_type": "Escolha o tipo da chave PIX."})
        if key:
            attrs["pix_key"] = _normalize_pix_key(key_type, key)
        elif "pix_key" in attrs:
            attrs["pix_key_type"] = ""
        account = attrs.get("bank_account", getattr(self.instance, "bank_account", ""))
        if account:
            bank_code = attrs.get("bank_code", getattr(self.instance, "bank_code", ""))
            agency = attrs.get("bank_agency", getattr(self.instance, "bank_agency", ""))
            if not bank_code or not agency:
                raise serializers.ValidationError({"bank_agency": "Informe banco e agência junto com a conta."})
        return attrs


class AuthSessionSerializer(serializers.ModelSerializer):
    is_current = serializers.SerializerMethodField()

    class Meta:
        model = AuthSession
        fields = [
            "public_id",
            "user_agent",
            "created_at",
            "last_seen_at",
            "expires_at",
            "is_current",
        ]
        read_only_fields = fields

    def get_is_current(self, obj: AuthSession) -> bool:
        current_session_id = self.context.get("current_session_id")
        return bool(current_session_id and str(obj.public_id) == str(current_session_id))


class WorkingHoursSerializer(serializers.ModelSerializer):
    weekday_display = serializers.CharField(
        source="get_weekday_display",
        read_only=True,
    )

    class Meta:
        model = WorkingHours
        fields = [
            "id",
            "weekday",
            "weekday_display",
            "start_time",
            "end_time",
            "is_active",
        ]

    def validate(self, attrs):
        start_time = attrs.get("start_time")
        end_time = attrs.get("end_time")
        if start_time and end_time and start_time >= end_time:
            raise serializers.ValidationError("O horário de início deve ser anterior ao horário de fim.")
        return attrs

    def create(self, validated_data):
        validated_data["therapist"] = self.context["request"].user
        return super().create(validated_data)


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uidb64 = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(
        write_only=True,
        min_length=8,
        style={"input_type": "password"},
    )
    new_password_confirm = serializers.CharField(
        write_only=True,
        style={"input_type": "password"},
    )

    def validate(self, attrs):
        if attrs["new_password"] != attrs["new_password_confirm"]:
            raise serializers.ValidationError(
                {"new_password_confirm": "As senhas não conferem."}  # nosec B105 -- mensagem de validação
            )

        try:
            uid = force_str(urlsafe_base64_decode(attrs["uidb64"]))
            user = User.objects.get(pk=uid)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            raise serializers.ValidationError(
                {"token": "O link de redefinição é inválido ou expirou."}  # nosec B105 -- mensagem pública
            )

        if not default_token_generator.check_token(user, attrs["token"]):
            raise serializers.ValidationError(
                {"token": "O link de redefinição é inválido ou expirou."}  # nosec B105 -- mensagem pública
            )

        _validate_password_strength(attrs["new_password"], user=user, field="new_password")
        attrs["user"] = user
        return attrs

    def save(self):
        user = self.validated_data["user"]
        user.set_password(self.validated_data["new_password"])
        user.save(update_fields=["password"])
        # O link de redefinição só chega no e-mail da conta.
        mark_verified(user)
        revoke_all_user_sessions(user=user, reason="password_reset")
        return user


class SafeTokenRefreshSerializer(serializers.Serializer):
    refresh = serializers.CharField(write_only=True)
    access = serializers.CharField(read_only=True)

    def validate(self, attrs):
        try:
            refresh = RefreshToken(attrs["refresh"])
        except TokenError as exc:
            raise InvalidToken(_INVALID_TOKEN_MESSAGE) from exc

        token_hash = refresh.get("hash_password")
        user_id = refresh.get("user_id")

        try:
            user = User.objects.get(id=user_id)
        except User.DoesNotExist as exc:
            raise InvalidToken(_INVALID_TOKEN_MESSAGE) from exc

        current_hash = get_md5_hash_password(user.password)
        if (
            not user.is_active
            or not token_hash
            or not secrets.compare_digest(str(token_hash), str(current_hash))
        ):
            raise InvalidToken(_INVALID_TOKEN_MESSAGE)

        try:
            return rotate_refresh_token(
                refresh=refresh,
                user=user,
                request=self.context.get("request"),
            )
        except TokenError as exc:
            raise InvalidToken(_INVALID_TOKEN_MESSAGE) from exc


__all__ = [
    "AuthSessionSerializer",
    "ChangePasswordSerializer",
    "LoginSerializer",
    "PasswordResetConfirmSerializer",
    "PasswordResetRequestSerializer",
    "PracticeSettingsSerializer",
    "RegisterSerializer",
    "SafeTokenRefreshSerializer",
    "UserProfileSerializer",
    "UserProfileUpdateSerializer",
    "WorkingHoursSerializer",
]
