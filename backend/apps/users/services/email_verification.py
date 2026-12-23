"""Confirmação do e-mail de quem se cadastra com senha.

O link leva um token assinado com o id do usuário e o e-mail da época; se o
e-mail mudar, o link antigo deixa de valer. Cadastros por Google/Microsoft já
chegam confirmados pelo provedor. Aceitar um convite ou redefinir a senha também
confirma: nos dois casos a pessoa abriu um link que só chegou nesse e-mail.

Sem confirmar, a pessoa usa o sistema, mas não manda mensagem a terceiros
(``require_verified_email``).
"""

from __future__ import annotations

import logging

from django.conf import settings
from django.core.signing import BadSignature, dumps, loads
from django.utils import timezone

from apps.core.public_errors import PublicPermissionDenied

from ..models import User

logger = logging.getLogger(__name__)

SALT = "users.email.confirm"
MAX_AGE_SECONDS = 3 * 24 * 60 * 60


class EmailConfirmationError(Exception):
    message = "O link de confirmação é inválido ou expirou. Peça um novo no sistema."


class EmailNotVerifiedError(PublicPermissionDenied):
    """Envio a terceiros por quem ainda não confirmou o próprio e-mail."""

    default_code = "email_not_verified"
    MESSAGE = (
        "Confirme seu e-mail antes de enviar convites ou mensagens a pacientes. "
        "Use “Reenviar link” no aviso do topo da tela para receber o link de novo."
    )

    def __init__(self) -> None:
        super().__init__(self.MESSAGE)


def require_verified_email(user: User) -> None:
    if user.email_verified_at is None:
        raise EmailNotVerifiedError()


def make_token(user: User) -> str:
    return dumps({"uid": user.pk, "email": user.email.lower()}, salt=SALT)


def confirmation_url(user: User) -> str:
    base = str(getattr(settings, "FRONTEND_URL", "http://localhost:3000")).rstrip("/")
    return f"{base}/confirmar-email?token={make_token(user)}"


def send_confirmation(user: User) -> None:
    """Envia o link; falha de e-mail não derruba o cadastro."""

    from apps.communications.infrastructure.messaging.email import send_email_confirmation

    if user.email_verified_at is not None:
        return
    try:
        send_email_confirmation(recipient=user.email, user_name=user.full_name, confirm_url=confirmation_url(user))
    except Exception as exc:
        logger.warning("email_confirmation_send_failed", extra={"exception_type": exc.__class__.__name__})


def mark_verified(user: User) -> None:
    if user.email_verified_at is None:
        user.email_verified_at = timezone.now()
        user.save(update_fields=["email_verified_at"])


def confirm(token: str) -> User:
    try:
        data = loads(token or "", salt=SALT, max_age=MAX_AGE_SECONDS)
    except BadSignature as exc:
        raise EmailConfirmationError() from exc
    user = User.objects.filter(pk=data.get("uid"), is_active=True).first()
    if user is None or user.email.lower() != str(data.get("email", "")):
        raise EmailConfirmationError()
    mark_verified(user)
    return user
