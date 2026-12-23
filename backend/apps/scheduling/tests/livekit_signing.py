"""Assina avisos como o servidor LiveKit, com o SDK oficial e chaves fictícias."""

from __future__ import annotations

import base64
import hashlib
import secrets
from datetime import timedelta

from livekit import api

URL = "wss://livekit.example.test"
KEY = "chave-ficticia"
# Aleatórias a cada execução: nenhum segredo fica no repositório.
SECRET = secrets.token_hex(32)
OTHER_SECRET = secrets.token_hex(32)


def configure_livekit(monkeypatch) -> None:
    monkeypatch.setenv("TELEMEDICINE_ENABLED", "True")
    monkeypatch.setenv("TELEMEDICINE_PROVIDER", "livekit")
    monkeypatch.setenv("LIVEKIT_URL", URL)
    monkeypatch.setenv("LIVEKIT_API_KEY", KEY)
    monkeypatch.setenv("LIVEKIT_API_SECRET", SECRET)


def sign(body: str, *, key: str = KEY, secret: str = SECRET, ttl: timedelta = timedelta(minutes=5)) -> str:
    digest = base64.b64encode(hashlib.sha256(body.encode()).digest()).decode()
    return api.AccessToken(key, secret).with_sha256(digest).with_ttl(ttl).to_jwt()
