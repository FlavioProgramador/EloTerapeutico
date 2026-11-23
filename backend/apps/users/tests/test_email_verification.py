"""Cadastro por senha recebe link de confirmação; o link confirma o e-mail."""

import re

import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.users.models import User
from apps.users.services import email_verification

pytestmark = pytest.mark.django_db


def _password() -> str:
    return "".join(["Confirm", "Pass", "2026!"])


def _register(email: str):
    return APIClient().post(
        "/api/v1/auth/register/",
        {
            "email": email,
            "full_name": "Pessoa Confirmacao",
            "password": _password(),
            "password_confirm": _password(),
            "terms_accepted": True,
            "privacy_accepted": True,
        },
        format="json",
    )


def _token_from_outbox() -> str:
    for message in mail.outbox:
        match = re.search(r"/confirmar-email\?token=(\S+)", message.body)
        if match:
            return match.group(1)
    raise AssertionError("nenhum e-mail de confirmação enviado")


def test_password_signup_sends_link_and_link_confirms(django_capture_on_commit_callbacks):
    mail.outbox = []
    with django_capture_on_commit_callbacks(execute=True):
        response = _register("confirmar.ficticio@example.test")
    assert response.status_code == 201
    assert response.data["user"]["email_verified"] is False

    token = _token_from_outbox()
    confirmed = APIClient().post("/api/v1/auth/email/confirm/", {"token": token}, format="json")
    assert confirmed.status_code == 200
    assert User.objects.get(email="confirmar.ficticio@example.test").email_verified_at is not None


def test_link_is_rejected_when_tampered_or_email_changed():
    user = User.objects.create_user(email="antigo.ficticio@example.test", password=_password(), full_name="Pessoa")
    token = email_verification.make_token(user)
    assert APIClient().post("/api/v1/auth/email/confirm/", {"token": token + "x"}, format="json").status_code == 400

    user.email = "novo.ficticio@example.test"
    user.save(update_fields=["email"])
    assert APIClient().post("/api/v1/auth/email/confirm/", {"token": token}, format="json").status_code == 400
    user.refresh_from_db()
    assert user.email_verified_at is None


def test_resend_needs_login_and_skips_confirmed_accounts():
    assert APIClient().post("/api/v1/auth/email/resend/").status_code in {401, 403}
    user = User.objects.create_user(email="reenviar.ficticio@example.test", password=_password(), full_name="Pessoa")
    client = APIClient()
    client.force_authenticate(user)
    mail.outbox = []
    assert client.post("/api/v1/auth/email/resend/").data == {"sent": True}
    assert _token_from_outbox()

    email_verification.mark_verified(user)
    assert client.post("/api/v1/auth/email/resend/").data == {"confirmed": True}
