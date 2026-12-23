"""Adaptador do LiveKit: permissões do token, erros controlados e assinatura."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import jwt
import pytest
from livekit import api
from livekit.api.twirp_client import ServerError

from apps.scheduling.integrations.telemedicine import get_telemedicine_provider
from apps.scheduling.integrations.telemedicine.exceptions import (
    TelemedicineProviderConfigurationError,
    TelemedicineProviderError,
    TelemedicineWebhookVerificationError,
)
from apps.scheduling.integrations.telemedicine.livekit import LiveKitTelemedicineProvider

from .livekit_signing import KEY, OTHER_SECRET, SECRET, URL, configure_livekit, sign


class FakeRoomService:
    def __init__(self):
        self.calls: list[tuple[str, object]] = []
        self.error: Exception | None = None

    async def _record(self, name, request):
        self.calls.append((name, request))
        if self.error:
            raise self.error
        return SimpleNamespace(name=getattr(request, "name", ""), sid="RM_ficticia")

    async def create_room(self, request):
        return await self._record("create_room", request)

    async def delete_room(self, request):
        return await self._record("delete_room", request)

    async def remove_participant(self, request):
        return await self._record("remove_participant", request)


class FakeLiveKitAPI:
    """No lugar do cliente HTTP do SDK; tokens e assinaturas continuam reais."""

    def __init__(self):
        self.room = FakeRoomService()
        self.credentials: list[tuple] = []
        self.closed = 0

    def __call__(self, *credentials):
        self.credentials.append(credentials)
        return self

    async def aclose(self):
        self.closed += 1


@pytest.fixture
def server(monkeypatch):
    configure_livekit(monkeypatch)
    fake = FakeLiveKitAPI()
    monkeypatch.setattr(api, "LiveKitAPI", fake)
    return fake


OPERATIONS = {
    "create_room": {"room_name": "tm_a", "max_participants": 2, "empty_timeout_seconds": 300},
    "close_room": {"room_name": "tm_a"},
    "remove_participant": {"room_name": "tm_a", "identity": "telemed:a:patient:1"},
}


# Salas --------------------------------------------------------------------


def test_room_is_created_with_the_participant_limit(server):
    room = LiveKitTelemedicineProvider().create_room(**OPERATIONS["create_room"])

    [(name, request)] = server.room.calls
    assert name == "create_room"
    assert (request.name, request.max_participants, request.empty_timeout) == ("tm_a", 2, 300)
    assert (room.name, room.sid) == ("tm_a", "RM_ficticia")
    assert server.credentials == [(URL, KEY, SECRET)]
    assert server.closed == 1


def test_participant_is_removed_only_from_the_given_room(server):
    LiveKitTelemedicineProvider().remove_participant(**OPERATIONS["remove_participant"])

    [(name, request)] = server.room.calls
    assert name == "remove_participant"
    assert (request.room, request.identity) == ("tm_a", "telemed:a:patient:1")
    assert server.closed == 1


@pytest.mark.parametrize("operation", OPERATIONS)
def test_server_failure_becomes_a_safe_error(server, operation):
    server.room.error = ServerError("unavailable", f"falha em {URL} com {SECRET}", status=503)

    with pytest.raises(TelemedicineProviderError) as captured:
        getattr(LiveKitTelemedicineProvider(), operation)(**OPERATIONS[operation])

    assert SECRET not in str(captured.value)
    assert URL not in str(captured.value)
    assert server.closed == 1  # a conexão é fechada mesmo com erro


def test_closing_a_room_that_is_gone_is_not_an_error(server):
    server.room.error = ServerError("not_found", "requested room does not exist", status=404)

    LiveKitTelemedicineProvider().close_room(room_name="tm_a")

    [(name, request)] = server.room.calls
    assert (name, request.room) == ("delete_room", "tm_a")


@pytest.mark.parametrize("missing", ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"])
@pytest.mark.parametrize("operation", [*OPERATIONS, "create_participant_token", "parse_webhook"])
def test_incomplete_configuration_never_reaches_the_server(monkeypatch, server, missing, operation):
    monkeypatch.setenv(missing, " ")
    arguments = {
        **OPERATIONS,
        "create_participant_token": {
            "room_name": "tm_a", "identity": "i", "display_name": "n", "role": "patient", "ttl_seconds": 60
        },
        "parse_webhook": {"body": "{}", "authorization": sign("{}")},
    }[operation]

    with pytest.raises(TelemedicineProviderConfigurationError):
        getattr(LiveKitTelemedicineProvider(), operation)(**arguments)

    assert server.credentials == []


def test_fake_provider_is_never_used_outside_debug(monkeypatch, settings):
    """O provedor simulado aceita qualquer assinatura: não pode valer em produção."""

    monkeypatch.setenv("TELEMEDICINE_PROVIDER", "fake")
    settings.DEBUG = False

    with pytest.raises(TelemedicineProviderConfigurationError):
        get_telemedicine_provider()


# Token --------------------------------------------------------------------


def test_token_opens_only_its_own_room_and_cannot_record(server):
    before = datetime.now(tz=UTC)
    credentials = LiveKitTelemedicineProvider().create_participant_token(
        room_name="tm_a",
        identity="telemed:a:patient:1",
        display_name="Paciente",
        role="patient",
        ttl_seconds=300,
    )

    claims = api.TokenVerifier(KEY, SECRET).verify(credentials.token)
    assert (claims.identity, claims.name) == ("telemed:a:patient:1", "Paciente")
    assert json.loads(claims.metadata) == {"role": "patient"}
    grants = claims.video
    assert (grants.room_join, grants.room) == (True, "tm_a")
    assert (grants.can_publish, grants.can_subscribe, grants.can_publish_data) == (True, True, False)
    assert not any((grants.room_record, grants.room_admin, grants.room_create, grants.room_list))
    assert (credentials.server_url, credentials.room_name) == (URL, "tm_a")
    assert SECRET not in repr(credentials)

    expires_at = datetime.fromtimestamp(
        jwt.decode(credentials.token, SECRET, algorithms=["HS256"], issuer=KEY)["exp"], tz=UTC
    )
    assert timedelta(seconds=295) < expires_at - before < timedelta(seconds=305)


def test_token_failure_becomes_a_safe_error(monkeypatch, server):
    def broken(*_args):
        raise ValueError(f"segredo recusado: {SECRET}")

    monkeypatch.setattr(api, "AccessToken", broken)
    with pytest.raises(TelemedicineProviderError) as captured:
        LiveKitTelemedicineProvider().create_participant_token(
            room_name="tm_a", identity="i", display_name="n", role="patient", ttl_seconds=60
        )

    assert SECRET not in str(captured.value)


# Webhook ------------------------------------------------------------------


def test_signed_webhook_is_translated_to_the_domain(server):
    body = json.dumps(
        {
            "id": "EV_1",
            "event": "participant_left",
            "createdAt": "1766450000",
            "room": {"name": "tm_a", "sid": "RM_1"},
            "participant": {
                "identity": "telemed:a:patient:1",
                "sid": "PA_1",
                "disconnectReason": "CONNECTION_TIMEOUT",
            },
        }
    )

    event = LiveKitTelemedicineProvider().parse_webhook(body=body, authorization=sign(body))

    assert (event.event_id, event.event_type) == ("EV_1", "participant_left")
    assert (event.room_name, event.room_sid) == ("tm_a", "RM_1")
    assert (event.participant_identity, event.participant_sid) == ("telemed:a:patient:1", "PA_1")
    assert event.occurred_at == datetime.fromtimestamp(1766450000, tz=UTC)
    assert event.disconnect_reason == "CONNECTION_TIMEOUT"


@pytest.mark.parametrize(
    ("reason", "expected"),
    [(None, ""), ("UNKNOWN_REASON", ""), (999, "999")],
    ids=["sem-motivo", "motivo-desconhecido", "motivo-de-versao-mais-nova"],
)
def test_webhook_without_a_known_reason_is_still_accepted(server, reason, expected):
    participant = {"identity": "telemed:a:patient:1"}
    if reason is not None:
        participant["disconnectReason"] = reason
    body = json.dumps({"id": "EV_1", "event": "participant_left", "participant": participant})

    event = LiveKitTelemedicineProvider().parse_webhook(body=body, authorization=sign(body))

    assert event.disconnect_reason == expected
    assert event.occurred_at is None


@pytest.mark.parametrize("case", ["sem-assinatura", "lixo", "outro-segredo", "outra-chave", "vencida", "corpo-alterado"])
def test_unverifiable_webhook_is_refused(server, case):
    body = json.dumps({"id": "EV_1", "event": "room_finished", "room": {"name": "tm_a"}})
    authorization = {
        "sem-assinatura": "",
        "lixo": "nao-e-um-token",
        "outro-segredo": sign(body, secret=OTHER_SECRET),
        "outra-chave": sign(body, key="outra-chave"),
        "vencida": sign(body, ttl=timedelta(hours=-1)),
        "corpo-alterado": sign(body.replace("tm_a", "tm_b")),
    }[case]

    with pytest.raises(TelemedicineWebhookVerificationError):
        LiveKitTelemedicineProvider().parse_webhook(body=body, authorization=authorization)


def test_participant_token_does_not_authenticate_a_webhook(server):
    """Quem entra na chamada tem um token válido, mas ele não assina avisos."""

    provider = LiveKitTelemedicineProvider()
    credentials = provider.create_participant_token(
        room_name="tm_a", identity="telemed:a:patient:1", display_name="Paciente", role="patient", ttl_seconds=300
    )

    with pytest.raises(TelemedicineWebhookVerificationError):
        provider.parse_webhook(body='{"id": "EV_1", "event": "room_finished"}', authorization=credentials.token)
