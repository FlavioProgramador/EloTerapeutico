"""Verificação em duas etapas: ativação, login em duas etapas, recuperação e desativação."""

import pytest
from rest_framework.test import APIClient

from apps.users.models import MFADevice, SocialAccount, User
from apps.users.services import mfa
from apps.users.services.social_auth import OAuthIdentity, resolve_identity

pytestmark = pytest.mark.django_db


def _password(suffix: str = "") -> str:
    return "".join(["Mfa", "Pass", "2026!", suffix])


@pytest.fixture
def user():
    return User.objects.create_user(email="mfa.ficticio@example.test", password=_password(), full_name="Pessoa MFA")


@pytest.fixture
def client(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


def _code(secret: str, offset: int = 0) -> str:
    return mfa.totp_at(secret, mfa.current_step() + offset)


def _enable(client) -> tuple[str, list[str]]:
    setup = client.post("/api/v1/auth/mfa/setup/", {"password": _password()}, format="json")
    assert setup.status_code == 200, setup.data
    assert setup.data["qr_code"].startswith("data:image/svg+xml")
    assert setup.data["otpauth_uri"].startswith("otpauth://totp/")
    secret = setup.data["secret"]
    confirm = client.post("/api/v1/auth/mfa/confirm/", {"code": _code(secret)}, format="json")
    assert confirm.status_code == 200, confirm.data
    return secret, confirm.data["recovery_codes"]


def _login(password: str | None = None):
    return APIClient().post(
        "/api/v1/auth/login/",
        {"email": "mfa.ficticio@example.test", "password": password or _password()},
        format="json",
    )


def test_totp_matches_rfc_6238_reference_vector():
    # RFC 6238, apêndice B: segredo "12345678901234567890", T=59 s → 94287082 (8 dígitos).
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert mfa.totp_at(secret, 59 // 30) == "287082"


def test_setup_requires_password_and_is_off_until_confirmed(client, user):
    wrong = client.post("/api/v1/auth/mfa/setup/", {"password": _password("x")}, format="json")
    assert wrong.status_code == 400
    client.post("/api/v1/auth/mfa/setup/", {"password": _password()}, format="json")
    assert client.get("/api/v1/auth/mfa/").data["enabled"] is False
    assert "access" in _login().data  # ainda entra só com a senha
    assert MFADevice.objects.get(user=user).secret  # segredo guardado (criptografado em repouso)


def test_enabled_login_needs_code_and_code_cannot_be_reused(client, user):
    secret, codes = _enable(client)
    assert len(codes) == 10
    assert client.get("/api/v1/auth/mfa/").data == {
        "enabled": True,
        "confirmed_at": client.get("/api/v1/auth/mfa/").data["confirmed_at"],
        "recovery_codes_remaining": 10,
        "requires_password": True,
    }

    first = _login()
    assert first.status_code == 200
    assert first.data["mfa_required"] is True
    assert "access" not in first.data and "refresh" not in first.data

    # O código usado na ativação não vale de novo; o do próximo passo vale.
    reused = APIClient().post(
        "/api/v1/auth/login/mfa/", {"mfa_token": first.data["mfa_token"], "code": _code(secret)}, format="json"
    )
    assert reused.status_code == 400
    ok = APIClient().post(
        "/api/v1/auth/login/mfa/", {"mfa_token": first.data["mfa_token"], "code": _code(secret, 1)}, format="json"
    )
    assert ok.status_code == 200
    assert ok.data["access"] and ok.data["refresh"]


def test_recovery_code_works_once(client):
    _, codes = _enable(client)
    token = _login().data["mfa_token"]
    used = APIClient().post("/api/v1/auth/login/mfa/", {"mfa_token": token, "code": codes[0]}, format="json")
    assert used.status_code == 200
    again = APIClient().post(
        "/api/v1/auth/login/mfa/", {"mfa_token": _login().data["mfa_token"], "code": codes[0]}, format="json"
    )
    assert again.status_code == 400
    assert client.get("/api/v1/auth/mfa/").data["recovery_codes_remaining"] == 9


def test_wrong_codes_lock_the_account(client, user):
    _enable(client)
    token = _login().data["mfa_token"]
    for _ in range(5):
        APIClient().post("/api/v1/auth/login/mfa/", {"mfa_token": token, "code": "000000"}, format="json")
    user.refresh_from_db()
    assert user.is_locked()


def test_challenge_expires_when_password_changes(client, user):
    secret, _ = _enable(client)
    token = _login().data["mfa_token"]
    user.set_password(_password("novo"))
    user.save()
    response = APIClient().post(
        "/api/v1/auth/login/mfa/", {"mfa_token": token, "code": _code(secret, 1)}, format="json"
    )
    assert response.data["error"]["code"] == "INVALID_CHALLENGE"


def test_disable_requires_password_and_code(client):
    secret, _ = _enable(client)
    assert (
        client.post("/api/v1/auth/mfa/disable/", {"password": _password(), "code": "123"}, format="json").status_code
        == 400
    )
    off = client.post("/api/v1/auth/mfa/disable/", {"password": _password(), "code": _code(secret, 1)}, format="json")
    assert off.status_code == 200
    assert "access" in _login().data


def test_social_login_does_not_skip_mfa(client, user):
    _enable(client)
    SocialAccount.objects.create(user=user, provider="google", subject="sub-mfa", email=user.email)
    identity = OAuthIdentity(
        provider="google", subject="sub-mfa", email=user.email, email_verified=True, full_name="Pessoa MFA"
    )
    result = resolve_identity(identity, request=None)
    assert result["status"] == "mfa_required"
    assert "access" not in result
