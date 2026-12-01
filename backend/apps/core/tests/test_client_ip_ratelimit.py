"""IP real do cliente atrás do BFF e rate limit por cliente."""

import pytest
from django.core.cache import cache
from django.test import RequestFactory, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from apps.audit.services.request_context import client_ip
from apps.core.ratelimit import client_ip_key

BFF_SECRET = "-".join(["bff", "segredo", "ficticio", "x" * 32])
BFF_IP = "10.0.0.5"


def _request(**meta):
    return RequestFactory().post("/api/v1/auth/login/", REMOTE_ADDR=BFF_IP, **meta)


@override_settings(BFF_PROXY_SECRET="")
def test_cabecalho_do_bff_e_ignorado_sem_segredo_configurado():
    request = _request(HTTP_X_ELO_CLIENT_IP="203.0.113.7", HTTP_X_ELO_PROXY_TOKEN="qualquer")
    assert client_ip(request) == BFF_IP


@override_settings(BFF_PROXY_SECRET=BFF_SECRET)
def test_cabecalho_do_bff_e_ignorado_com_token_errado_ou_ausente():
    forjado = _request(HTTP_X_ELO_CLIENT_IP="203.0.113.7", HTTP_X_ELO_PROXY_TOKEN="x" * 40)
    sem_token = _request(HTTP_X_ELO_CLIENT_IP="203.0.113.7")
    assert client_ip(forjado) == BFF_IP
    assert client_ip(sem_token) == BFF_IP


@override_settings(BFF_PROXY_SECRET=BFF_SECRET)
def test_ip_do_bff_autenticado_e_usado_e_validado():
    valido = _request(HTTP_X_ELO_CLIENT_IP="2001:db8::1", HTTP_X_ELO_PROXY_TOKEN=BFF_SECRET)
    invalido = _request(HTTP_X_ELO_CLIENT_IP="não-é-ip", HTTP_X_ELO_PROXY_TOKEN=BFF_SECRET)
    assert client_ip(valido) == "2001:db8::1"
    assert client_ip_key("grupo", valido) == "2001:db8::1"
    assert client_ip(invalido) == BFF_IP


@pytest.mark.django_db
@override_settings(BFF_PROXY_SECRET=BFF_SECRET, RATELIMIT_ENABLE=True)
def test_limite_de_login_e_por_cliente_e_nao_global():
    cache.clear()
    url = reverse("auth-login")
    payload = {"email": "ninguem@example.test", "password": "senha-ficticia"}

    def tentar(ip: str) -> int:
        client = APIClient(REMOTE_ADDR=BFF_IP)
        client.credentials(HTTP_X_ELO_CLIENT_IP=ip, HTTP_X_ELO_PROXY_TOKEN=BFF_SECRET)
        return client.post(url, payload, format="json").status_code

    try:
        primeiras = [tentar("203.0.113.10") for _ in range(5)]
        assert 403 not in primeiras and 429 not in primeiras
        assert tentar("203.0.113.10") in {403, 429}
        # Outro paciente/terapeuta atrás do mesmo BFF não é bloqueado.
        assert tentar("198.51.100.20") not in {403, 429}
    finally:
        cache.clear()
