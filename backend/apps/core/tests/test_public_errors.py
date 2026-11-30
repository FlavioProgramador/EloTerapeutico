"""Só texto declarado público chega à resposta da API."""

from django.core.exceptions import PermissionDenied, ValidationError

from apps.core.exceptions.public import (
    DEFAULT_PUBLIC_MESSAGE,
    PublicError,
    PublicPermissionDenied,
    public_message,
)
from apps.scheduling.exceptions import RecurrenceConflictError


def test_public_errors_keep_their_message():
    assert public_message(PublicError("Horário ocupado.")) == "Horário ocupado."
    assert public_message(RecurrenceConflictError("Conflito na série.")) == "Conflito na série."
    denied = PublicPermissionDenied("Seu plano não inclui SMS.")
    assert isinstance(denied, PermissionDenied)
    assert public_message(denied) == "Seu plano não inclui SMS."


def test_validation_error_messages_are_public():
    assert public_message(ValidationError(["Informe o e-mail.", "Telefone inválido."])) == (
        "Informe o e-mail. Telefone inválido."
    )


def test_other_errors_never_leak_their_text():
    internal = RuntimeError('relation "users_user" does not exist at /srv/app/db.py')
    assert public_message(internal) == DEFAULT_PUBLIC_MESSAGE
    assert public_message(PermissionDenied("detalhe interno"), "Sem acesso.") == "Sem acesso."
