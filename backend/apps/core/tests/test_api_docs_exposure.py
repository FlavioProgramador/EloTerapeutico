"""Schema OpenAPI e Swagger só existem quando API_DOCS_ENABLED está ligado."""

import importlib

from django.test import override_settings
from django.urls import NoReverseMatch, clear_url_caches, reverse

import config.urls


def _reload_urls():
    clear_url_caches()
    importlib.reload(config.urls)


def test_api_docs_routes_disappear_when_disabled():
    try:
        with override_settings(API_DOCS_ENABLED=False):
            _reload_urls()
            for name in ("schema", "swagger-ui", "redoc"):
                try:
                    reverse(name)
                except NoReverseMatch:
                    continue
                raise AssertionError(f"rota {name} publicada com API_DOCS_ENABLED=False")
    finally:
        _reload_urls()

    assert reverse("schema") == "/api/schema/"


def test_production_settings_force_docs_off():
    source = importlib.util.find_spec("config.settings.production").origin
    with open(source, encoding="utf-8") as handle:
        text = handle.read()
    assert "API_DOCS_ENABLED = False" in text
