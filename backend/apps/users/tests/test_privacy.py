"""Exportar dados da conta, pedir exclusão e desconectar Google/Microsoft."""

import json

import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.users.models import AccountDeletionRequest, SocialAccount, User

pytestmark = pytest.mark.django_db


def _password() -> str:
    return "".join(["Privacy", "Pass", "2026!"])


@pytest.fixture
def user():
    return User.objects.create_user(email="titular.ficticio@example.test", password=_password(), full_name="Titular")


@pytest.fixture
def client(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


def test_export_downloads_account_data_without_patients(client, user):
    SocialAccount.objects.create(user=user, provider="google", subject="sub-1", email=user.email)
    response = client.get("/api/v1/auth/me/export/")
    assert response.status_code == 200
    assert "attachment" in response["Content-Disposition"]
    data = json.loads(response.content)
    assert data["perfil"]["email"] == user.email
    assert data["seguranca"]["logins_conectados"][0]["provedor"] == "Google"
    assert "pacientes" not in data and "prontuarios" not in data


def test_deletion_request_needs_password_is_unique_and_cancelable(client, settings, django_capture_on_commit_callbacks):
    settings.PRIVACY_CONTACT_EMAIL = "encarregado@example.test"
    assert client.post("/api/v1/auth/me/deletion-request/", {"password": "errada"}, format="json").status_code == 400

    mail.outbox = []
    with django_capture_on_commit_callbacks(execute=True):
        created = client.post(
            "/api/v1/auth/me/deletion-request/", {"password": _password(), "reason": "Não uso mais"}, format="json"
        )
    assert created.status_code == 201
    assert created.data["pending"] is True
    assert mail.outbox[0].to == ["encarregado@example.test"]
    assert "Titular" not in mail.outbox[0].body  # o aviso não leva dados pessoais

    again = client.post("/api/v1/auth/me/deletion-request/", {"password": _password()}, format="json")
    assert again.data["error"]["code"] == "ALREADY_PENDING"

    assert client.delete("/api/v1/auth/me/deletion-request/").data["pending"] is False
    assert AccountDeletionRequest.objects.get().status == AccountDeletionRequest.Status.CANCELED


def test_unlink_social_account_but_never_the_last_way_in(client, user):
    SocialAccount.objects.create(user=user, provider="google", subject="sub-1", email=user.email)
    listed = client.get("/api/v1/auth/social-accounts/").data
    assert listed["has_password"] is True
    assert [item["provider"] for item in listed["accounts"]] == ["google"]
    assert client.delete("/api/v1/auth/social-accounts/google/").status_code == 204

    social_only = User.objects.create_user(email="so.google@example.test", password=None, full_name="Só Google")
    SocialAccount.objects.create(user=social_only, provider="google", subject="sub-2", email=social_only.email)
    api = APIClient()
    api.force_authenticate(social_only)
    blocked = api.delete("/api/v1/auth/social-accounts/google/")
    assert blocked.data["error"]["code"] == "LAST_LOGIN_METHOD"
    assert SocialAccount.objects.filter(user=social_only).exists()
