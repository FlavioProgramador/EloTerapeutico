# mypy: ignore-errors
"""Campos Django compartilhados para dados sensíveis.

Regra principal: um texto que não pôde ser lido nunca substitui o original.
Com a chave errada, a leitura devolve ``UnreadableText``: na tela aparece o
aviso, mas o valor carrega o texto cifrado, que volta igual para o banco se o
registro for salvo. O aviso recebido como texto comum (um formulário reenviado,
por exemplo) é recusado com ``UnreadableDataError``.
"""

import base64
import hashlib
import json
import logging
import time

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.db import models

logger = logging.getLogger(__name__)

UNREADABLE_PLACEHOLDER = "[DADO INACESSÍVEL]"
# O mesmo aviso dentro de um JSON gravado com os acentos escapados.
_ESCAPED_PLACEHOLDER = json.dumps(UNREADABLE_PLACEHOLDER)[1:-1]

ALERT_INTERVAL_SECONDS = 3600
_last_alert_at: float | None = None


class UnreadableDataError(Exception):
    """Tentativa de gravar o aviso de dado ilegível no lugar do texto."""

    def __init__(self):
        super().__init__("O aviso de dado ilegível não pode ser gravado como texto.")


class UnreadableText(str):
    """Texto mostrado no lugar de um dado ilegível, com o cifrado original junto."""

    def __new__(cls, token: str, text: str = UNREADABLE_PLACEHOLDER):
        value = super().__new__(cls, text)
        value.token = token
        return value

    def __getnewargs__(self):
        return self.token, str(self)


def _derive_key(raw_key: str) -> bytes:
    hashed = hashlib.sha256(raw_key.encode()).digest()
    return base64.urlsafe_b64encode(hashed)


def _write_key() -> tuple[str, str]:
    """Versão e chave usadas para gravar: a nova, se houver troca em andamento."""

    new_key = getattr(settings, "FIELD_ENCRYPTION_KEY_V2", "")
    return ("v2", new_key) if new_key else ("v1", settings.FIELD_ENCRYPTION_KEY)


def _decrypt_with(key: str, token: str) -> str | None:
    ciphertext = token.split(":", 1)[-1]
    try:
        return Fernet(_derive_key(key)).decrypt(ciphertext.encode()).decode()
    except (InvalidToken, ValueError, TypeError):
        return None


def is_current(token: str) -> bool:
    """O valor já está cifrado com a chave de gravação atual."""

    return _decrypt_with(_write_key()[1], token) is not None


def try_decrypt(token: str) -> str | None:
    """Texto original, ou ``None`` se nenhuma chave configurada abre o valor.

    Tenta todas as chaves em vez de confiar no prefixo de versão: depois de uma
    troca, a chave nova vira a principal e os valores ``v2:`` continuam válidos.
    """

    for key in dict.fromkeys((_write_key()[1], settings.FIELD_ENCRYPTION_KEY)):
        text = _decrypt_with(key, token)
        if text is not None:
            return text
    return None


def contains_placeholder(text: str) -> bool:
    return UNREADABLE_PLACEHOLDER in text or _ESCAPED_PLACEHOLDER in text


def encrypt_unchecked(text: str) -> str:
    """Cifra sem recusar o aviso. Só para regravar o que já está no banco."""

    version, key = _write_key()
    return f"{version}:{Fernet(_derive_key(key)).encrypt(text.encode()).decode()}"


def encrypt_value(value: str) -> str:
    if not value:
        return value
    if isinstance(value, UnreadableText):
        return value.token
    if contains_placeholder(value):
        raise UnreadableDataError
    return encrypt_unchecked(value)


def decrypt_value(token: str, *, source: str = "") -> str:
    if not token:
        return token

    text = try_decrypt(token)
    if text is None:
        _alert_unreadable(source)
        return UnreadableText(token)
    if contains_placeholder(text):
        # Gravado por uma versão antiga: preserva como está para o restante do
        # registro continuar editável.
        return UnreadableText(token, text)
    return text


def _alert_unreadable(source: str) -> None:
    """Log ``CRITICAL`` (evento no Sentry) no máximo uma vez por hora e processo."""

    global _last_alert_at
    now = time.monotonic()
    if _last_alert_at is not None and now - _last_alert_at < ALERT_INTERVAL_SECONDS:
        return
    _last_alert_at = now
    logger.critical("encrypted_field_unreadable", extra={"source": source})


class EncryptedTextField(models.TextField):
    """TextField que criptografa valores antes da persistência."""

    def from_db_value(self, value, expression, connection):
        if value is None or not isinstance(value, str):
            return value
        return decrypt_value(value, source=f"{self.model._meta.label}.{self.name}")

    def to_python(self, value):
        return value

    def get_prep_value(self, value):
        if value is None:
            return value
        return encrypt_value(value)
