"""Login com Google e Microsoft: fluxo, validação do id_token e vínculo de contas.

O provedor é simulado: geramos uma chave RSA local, assinamos o ``id_token`` e
substituímos só a troca do ``code`` e a busca da chave pública (JWKS).
"""

import time
from types import SimpleNamespace
from unittest import mock
from urllib.parse import parse_qs, urlparse

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import override_settings
from rest_framework.test import APIClient

from apps.users.models import SocialAccount, User
from apps.users.services import social_auth

GOOGLE_ID = "google-client-id-test"
MS_ID = "microsoft-client-id-test"
OAUTH_SETTINGS = {
    "GOOGLE_OAUTH_CLIENT_ID": GOOGLE_ID,
    "GOOGLE_OAUTH_CLIENT_SECRET": "".join(["google", "-secret-", "test"]),
    "MICROSOFT_OAUTH_CLIENT_ID": MS_ID,
    "MICROSOFT_OAUTH_CLIENT_SECRET": "".join(["ms", "-secret-", "test"]),
    "MICROSOFT_OAUTH_TENANT": "common",
    "FRONTEND_URL": "http://localhost:3000",
}
PRIVATE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _password(suffix: str = "") -> str:
    return "".join(["Social", "Pass", "2026!", suffix])


def _id_token(expected_nonce: str, **overrides) -> str:
    now = int(time.time())
    claims = {
        "iss": "https://accounts.google.com",
        "aud": GOOGLE_ID,
        "sub": "google-sub-1",
        "email": "pessoa.ficticia@example.com",
        "email_verified": True,
        "name": "Pessoa Ficticia",
        "iat": now,
        "exp": now + 300,
        "nonce": expected_nonce,
    }
    claims.update(overrides)
    claims = {key: value for key, value in claims.items() if value is not None}
    return jwt.encode(claims, PRIVATE_KEY, algorithm="RS256")


@pytest.fixture
def client():
    return APIClient()


@pytest.fixture(autouse=True)
def oauth_settings():
    with override_settings(**OAUTH_SETTINGS):
        with mock.patch.object(social_auth, "_signing_key", return_value=PRIVATE_KEY.public_key()):
            yield


def _start(client, provider="google", next_path="/dashboard"):
    response = client.post(f"/api/v1/auth/oauth/{provider}/start/", {"next": next_path}, format="json")
    assert response.status_code == 200
    query = parse_qs(urlparse(response.data["authorization_url"]).query)
    return response.data["flow"], query


def _callback(client, *, provider="google", token_overrides=None, state=None, start=None):
    flow, query = start or _start(client, provider)
    nonce = query["nonce"][0]
    token = _id_token(nonce, **(token_overrides or {}))
    exchange = SimpleNamespace(status_code=200, json=lambda: {"id_token": token})
    with mock.patch.object(social_auth.httpx, "post", return_value=exchange) as post:
        response = client.post(
            f"/api/v1/auth/oauth/{provider}/callback/",
            {"code": "code-from-provider", "state": state or query["state"][0], "flow": flow},
            format="json",
        )
    return response, post


@pytest.mark.django_db
def test_providers_lists_only_configured(client):
    assert [item["id"] for item in client.get("/api/v1/auth/oauth/providers/").data["providers"]] == [
        "google",
        "microsoft",
    ]
    with override_settings(MICROSOFT_OAUTH_CLIENT_SECRET=""):
        assert [item["id"] for item in client.get("/api/v1/auth/oauth/providers/").data["providers"]] == ["google"]


@pytest.mark.django_db
def test_start_uses_pkce_state_nonce_and_bff_callback(client):
    flow, query = _start(client)
    assert flow
    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == ["http://localhost:3000/api/auth/oauth/google/callback"]
    assert len(query["state"][0]) >= 32 and len(query["nonce"][0]) >= 32
    assert client.post("/api/v1/auth/oauth/github/start/", {}, format="json").status_code == 404


@pytest.mark.django_db
def test_start_drops_external_next(client):
    flow, query = _start(client, next_path="https://evil.example/")
    response, _ = _callback(client, start=(flow, query))
    assert response.data["next"] == ""


@pytest.mark.django_db
def test_callback_rejects_wrong_state(client):
    response, post = _callback(client, state="x" * 40)
    assert response.status_code == 400
    assert response.data["error"]["code"] == "INVALID_FLOW"
    post.assert_not_called()


@pytest.mark.django_db
def test_callback_rejects_wrong_nonce_audience_and_issuer(client):
    response, _ = _callback(client, token_overrides={"nonce": "outro"})
    assert response.data["error"]["code"] == "INVALID_FLOW"
    response, _ = _callback(client, token_overrides={"aud": "outro-app"})
    assert response.data["error"]["code"] == "PROVIDER_ERROR"
    response, _ = _callback(client, token_overrides={"iss": "https://evil.example"})
    assert response.data["error"]["code"] == "PROVIDER_ERROR"


@pytest.mark.django_db
def test_callback_sends_code_verifier_and_secret_only_to_provider(client):
    response, post = _callback(client)
    assert response.status_code == 200
    sent = post.call_args.kwargs["data"]
    assert sent["code_verifier"] and sent["client_secret"]
    assert "tokens" not in str(response.data.get("pending", ""))


@pytest.mark.django_db
def test_unverified_email_is_rejected(client):
    response, _ = _callback(client, token_overrides={"email_verified": False})
    assert response.data["error"]["code"] == "EMAIL_NOT_VERIFIED"
    assert not User.objects.filter(email="pessoa.ficticia@example.com").exists()


@pytest.mark.django_db
def test_new_identity_goes_to_signup_and_registration_creates_linked_user(client):
    response, _ = _callback(client)
    assert response.data["status"] == "signup_required"
    pending = response.data["pending"]

    info = client.post("/api/v1/auth/oauth/pending/", {"pending": pending}, format="json").data
    assert info == {
        "kind": "signup",
        "provider": "google",
        "provider_name": "Google",
        "email": "pessoa.ficticia@example.com",
        "full_name": "Pessoa Ficticia",
    }

    registration = client.post(
        "/api/v1/auth/register/",
        {
            "email": "outro@example.com",  # ignorado: vale o e-mail confirmado pelo Google
            "full_name": "Pessoa Ficticia",
            "phone": "",
            "terms_accepted": True,
            "privacy_accepted": True,
            "social_signup": pending,
        },
        format="json",
    )
    assert registration.status_code == 201, registration.data
    user = User.objects.get(email="pessoa.ficticia@example.com")
    assert not user.has_usable_password()
    assert user.email_verified_at is not None  # o provedor já confirmou o e-mail
    assert user.terms_accepted_at is not None
    assert SocialAccount.objects.filter(user=user, provider="google", subject="google-sub-1").exists()

    again, _ = _callback(client)
    assert again.data["status"] == "authenticated"
    assert again.data["access"] and again.data["refresh"]


@pytest.mark.django_db
def test_registration_requires_password_without_social_token(client):
    response = client.post(
        "/api/v1/auth/register/",
        {"email": "sem.senha@example.com", "full_name": "Sem Senha", "terms_accepted": True, "privacy_accepted": True},
        format="json",
    )
    assert response.status_code == 400
    assert not User.objects.filter(email="sem.senha@example.com").exists()


@pytest.mark.django_db
def test_forged_signup_token_is_rejected(client):
    response = client.post(
        "/api/v1/auth/register/",
        {
            "full_name": "Falso",
            "email": "falso@example.com",
            "terms_accepted": True,
            "privacy_accepted": True,
            "social_signup": "token-inventado",
        },
        format="json",
    )
    assert response.status_code == 400
    assert not User.objects.filter(email="falso@example.com").exists()


@pytest.mark.django_db
def test_existing_email_requires_password_before_linking(client):
    user = User.objects.create_user(
        email="pessoa.ficticia@example.com", password=_password(), full_name="Pessoa Ficticia"
    )

    response, _ = _callback(client)
    assert response.data["status"] == "link_required"
    assert "access" not in response.data
    pending = response.data["pending"]

    wrong = client.post("/api/v1/auth/oauth/link/", {"pending": pending, "password": _password("x")}, format="json")
    assert wrong.status_code == 400
    assert wrong.data["error"]["code"] == "INVALID_CREDENTIALS"
    user.refresh_from_db()
    assert user.failed_login_attempts == 1
    assert not SocialAccount.objects.exists()

    linked = client.post("/api/v1/auth/oauth/link/", {"pending": pending, "password": _password()}, format="json")
    assert linked.status_code == 200
    assert linked.data["access"] and linked.data["refresh"]
    assert SocialAccount.objects.get(provider="google").user == user

    direct, _ = _callback(client)
    assert direct.data["status"] == "authenticated"


@pytest.mark.django_db
def test_linked_but_inactive_user_cannot_enter(client):
    user = User.objects.create_user(
        email="inativa@example.com", password=_password(), full_name="Inativa", is_active=False
    )
    SocialAccount.objects.create(user=user, provider="google", subject="google-sub-1", email=user.email)
    response, _ = _callback(client)
    assert response.data["error"]["code"] == "ACCOUNT_UNAVAILABLE"


@pytest.mark.django_db
def test_pending_token_cannot_be_used_for_other_kind(client):
    response, _ = _callback(client)
    signup_pending = response.data["pending"]
    link = client.post("/api/v1/auth/oauth/link/", {"pending": signup_pending, "password": _password()}, format="json")
    assert link.data["error"]["code"] == "INVALID_PENDING"


@pytest.mark.django_db
def test_microsoft_personal_account_is_verified_and_work_account_needs_claim(client):
    consumer = social_auth.MICROSOFT_CONSUMER_TENANT
    base = {"aud": MS_ID, "sub": "ms-sub-1", "email_verified": None}
    ok, _ = _callback(
        client,
        provider="microsoft",
        token_overrides={**base, "tid": consumer, "iss": f"https://login.microsoftonline.com/{consumer}/v2.0"},
    )
    assert ok.data["status"] == "signup_required"

    work_tenant = "11111111-2222-3333-4444-555555555555"
    work = {
        **base,
        "sub": "ms-sub-2",
        "tid": work_tenant,
        "iss": f"https://login.microsoftonline.com/{work_tenant}/v2.0",
    }
    blocked, _ = _callback(client, provider="microsoft", token_overrides=work)
    assert blocked.data["error"]["code"] == "EMAIL_NOT_VERIFIED"
    allowed, _ = _callback(client, provider="microsoft", token_overrides={**work, "xms_edov": True})
    assert allowed.data["status"] == "signup_required"

    spoofed, _ = _callback(
        client,
        provider="microsoft",
        token_overrides={**base, "tid": consumer, "iss": "https://login.microsoftonline.com/outro/v2.0"},
    )
    assert spoofed.data["error"]["code"] == "PROVIDER_ERROR"
