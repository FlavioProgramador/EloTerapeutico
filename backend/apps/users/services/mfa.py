"""Verificação em duas etapas com app autenticador (TOTP, RFC 6238).

Implementação própria e curta: HMAC-SHA1, passo de 30 s, 6 dígitos, tolerância
de um passo para relógios desalinhados. Um código aceito não vale de novo
(``last_used_step``). Os códigos de recuperação são de uso único e só o HMAC
deles fica no banco.

O login com senha (ou com Google/Microsoft) de quem tem a verificação ativa
não emite sessão: devolve um desafio assinado que expira em 5 minutos e só
vira sessão com um código válido.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
import time
from typing import Any
from urllib.parse import quote, urlencode

import segno
from django.conf import settings
from django.core.signing import BadSignature, dumps, loads
from django.db import transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac

from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event

from ..models import MFADevice, MFARecoveryCode, User
from .sessions import issue_token_pair

ISSUER = "Elo Terapêutico"
STEP_SECONDS = 30
DIGITS = 6
WINDOW = 1
RECOVERY_CODES = 10
CHALLENGE_SALT = "users.mfa.login"
MFA_CHALLENGE_HMAC_SALT = "users.mfa.login.password-fingerprint"
CHALLENGE_MAX_AGE_SECONDS = 300
MAX_FAILED_ATTEMPTS = 5


class MFAError(Exception):
    MESSAGES = {
        "already_enabled": "A verificação em duas etapas já está ativa.",
        "not_enabled": "A verificação em duas etapas não está ativa.",
        "setup_missing": "Comece a configuração de novo.",
        "invalid_code": "Código inválido ou expirado.",
        "invalid_password": "Senha incorreta.",  # nosec B105
        "invalid_challenge": "A verificação expirou. Entre de novo.",
        "account_unavailable": "Não foi possível entrar com esta conta.",
    }

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
        self.message = self.MESSAGES[code]


# --- TOTP -----------------------------------------------------------------


def generate_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _decode_secret(secret: str) -> bytes:
    padded = secret.upper() + "=" * (-len(secret) % 8)
    return base64.b32decode(padded)


def totp_at(secret: str, step: int) -> str:
    digest = hmac.new(_decode_secret(secret), struct.pack(">Q", step), hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    value = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(value % 10**DIGITS).zfill(DIGITS)


def current_step(now: float | None = None) -> int:
    return int((now if now is not None else time.time()) // STEP_SECONDS)


def _clean(code: str) -> str:
    return "".join(ch for ch in str(code or "") if ch.isalnum()).upper()


def _matching_step(secret: str, code: str, *, after_step: int) -> int | None:
    code = _clean(code)
    if len(code) != DIGITS or not code.isdigit():
        return None
    now = current_step()
    for step in range(now - WINDOW, now + WINDOW + 1):
        if step > after_step and hmac.compare_digest(totp_at(secret, step), code):
            return step
    return None


def otpauth_uri(user: User, secret: str) -> str:
    label = quote(f"{ISSUER}:{user.email}")
    query = urlencode(
        {"secret": secret, "issuer": ISSUER, "algorithm": "SHA1", "digits": DIGITS, "period": STEP_SECONDS}
    )
    return f"otpauth://totp/{label}?{query}"


def qr_data_uri(uri: str) -> str:
    return segno.make(uri, error="m").svg_data_uri(scale=5, border=2, dark="#161513", light="#ffffff")


# --- Códigos de recuperação -----------------------------------------------


def _hash_recovery(code: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), _clean(code).encode(), hashlib.sha256).hexdigest()


def _new_recovery_codes(user: User) -> list[str]:
    MFARecoveryCode.objects.filter(user=user).delete()
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    codes = ["".join(secrets.choice(alphabet) for _ in range(10)) for _ in range(RECOVERY_CODES)]
    MFARecoveryCode.objects.bulk_create([MFARecoveryCode(user=user, code_hash=_hash_recovery(code)) for code in codes])
    return [f"{code[:5]}-{code[5:]}" for code in codes]


def _use_recovery_code(user: User, code: str) -> bool:
    cleaned = _clean(code)
    if len(cleaned) != 10:
        return False
    updated = MFARecoveryCode.objects.filter(user=user, code_hash=_hash_recovery(cleaned), used_at__isnull=True).update(
        used_at=timezone.now()
    )
    return updated == 1


# --- Estado e configuração ------------------------------------------------


def confirmed_device(user: User) -> MFADevice | None:
    device = MFADevice.objects.filter(user=user).first()
    return device if device and device.is_confirmed else None


def is_enabled(user: User) -> bool:
    return MFADevice.objects.filter(user=user, confirmed_at__isnull=False).exists()


def status_for(user: User) -> dict[str, Any]:
    device = confirmed_device(user)
    return {
        "enabled": device is not None,
        "confirmed_at": device.confirmed_at if device else None,
        "recovery_codes_remaining": (
            MFARecoveryCode.objects.filter(user=user, used_at__isnull=True).count() if device else 0
        ),
        "requires_password": user.has_usable_password(),
    }


def _check_password(user: User, password: str | None) -> None:
    # Contas criadas só com Google/Microsoft não têm senha local.
    if user.has_usable_password() and not user.check_password(password or ""):
        raise MFAError("invalid_password")


def _audit(user: User, request, action: str, label: str) -> None:
    record_audit_event(
        action=action,
        actor=user,
        resource=user,
        resource_repr=f"users.User#{user.pk}:{label}",
        request=request,
        source="users.mfa",
        on_commit=True,
    )


@transaction.atomic
def start_setup(user: User, *, password: str | None) -> dict[str, str]:
    _check_password(user, password)
    if is_enabled(user):
        raise MFAError("already_enabled")
    secret = generate_secret()
    MFADevice.objects.update_or_create(
        user=user, defaults={"secret": secret, "confirmed_at": None, "last_used_step": 0}
    )
    uri = otpauth_uri(user, secret)
    return {"secret": secret, "otpauth_uri": uri, "qr_code": qr_data_uri(uri)}


@transaction.atomic
def confirm_setup(user: User, *, code: str, request=None) -> list[str]:
    device = MFADevice.objects.select_for_update().filter(user=user).first()
    if device is None:
        raise MFAError("setup_missing")
    if device.is_confirmed:
        raise MFAError("already_enabled")
    step = _matching_step(device.secret, code, after_step=device.last_used_step)
    if step is None:
        raise MFAError("invalid_code")
    device.confirmed_at = timezone.now()
    device.last_used_step = step
    device.save(update_fields=["confirmed_at", "last_used_step"])
    codes = _new_recovery_codes(user)
    _audit(user, request, AuditLog.Action.CREATE, "mfa_enabled")
    return codes


def verify_second_factor(user: User, code: str) -> bool:
    """Aceita um código do app ou um código de recuperação (que deixa de valer)."""

    with transaction.atomic():
        device = MFADevice.objects.select_for_update().filter(user=user, confirmed_at__isnull=False).first()
        if device is None:
            return False
        step = _matching_step(device.secret, code, after_step=device.last_used_step)
        if step is not None:
            device.last_used_step = step
            device.save(update_fields=["last_used_step"])
            return True
    return _use_recovery_code(user, code)


@transaction.atomic
def disable(user: User, *, password: str | None, code: str, request=None) -> None:
    _check_password(user, password)
    if not is_enabled(user):
        raise MFAError("not_enabled")
    if not verify_second_factor(user, code):
        raise MFAError("invalid_code")
    MFADevice.objects.filter(user=user).delete()
    MFARecoveryCode.objects.filter(user=user).delete()
    _audit(user, request, AuditLog.Action.DELETE, "mfa_disabled")


@transaction.atomic
def regenerate_recovery_codes(user: User, *, code: str, request=None) -> list[str]:
    if not is_enabled(user):
        raise MFAError("not_enabled")
    if not verify_second_factor(user, code):
        raise MFAError("invalid_code")
    codes = _new_recovery_codes(user)
    _audit(user, request, AuditLog.Action.UPDATE, "mfa_recovery_codes_regenerated")
    return codes


# --- Login em duas etapas -------------------------------------------------


def _password_fingerprint(user: User) -> str:
    # Muda quando a senha muda, sem expor nada do hash no desafio assinado. Mesmo
    # mecanismo do Django para invalidar sessões: HMAC do hash já armazenado
    # (nunca da senha em texto), com sal próprio para este uso.
    return salted_hmac(MFA_CHALLENGE_HMAC_SALT, user.password, algorithm="sha256").hexdigest()[:16]


def issue_challenge(user: User) -> str:
    return dumps({"uid": user.pk, "pw": _password_fingerprint(user)}, salt=CHALLENGE_SALT, compress=True)


def challenge_response(user: User) -> dict[str, Any]:
    return {"mfa_required": True, "mfa_token": issue_challenge(user)}


def complete_login(token: str, code: str, *, request) -> dict[str, Any]:
    from ..api.serializers import UserProfileSerializer

    try:
        data = loads(token or "", salt=CHALLENGE_SALT, max_age=CHALLENGE_MAX_AGE_SECONDS)
    except BadSignature as exc:
        raise MFAError("invalid_challenge") from exc
    user = User.objects.filter(pk=data.get("uid")).first()
    # A troca de senha depois do desafio invalida o desafio.
    if user is None or not hmac.compare_digest(_password_fingerprint(user), str(data.get("pw", ""))):
        raise MFAError("invalid_challenge")
    if not user.is_active or user.is_locked():
        raise MFAError("account_unavailable")
    if not verify_second_factor(user, code):
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= MAX_FAILED_ATTEMPTS:
            user.lock_account(minutes=30)
        else:
            user.save(update_fields=["failed_login_attempts"])
        raise MFAError("invalid_code")
    user.reset_login_attempts()
    return {**issue_token_pair(user=user, request=request), "user": UserProfileSerializer(user).data}
