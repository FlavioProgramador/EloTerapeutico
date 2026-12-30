"""Sem ``DJANGO_SETTINGS_MODULE``, um servidor nunca sobe com os settings de desenvolvimento."""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[3]
PRODUCTION = "config.settings.production"


def _run(code: str, **extra: str) -> subprocess.CompletedProcess:
    env = {key: value for key, value in os.environ.items() if key != "DJANGO_SETTINGS_MODULE"}
    return subprocess.run(
        [sys.executable, "-c", code],
        cwd=BACKEND,
        env={**env, **extra},
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )


def test_config_package_defaults_to_production():
    """``celery -A config`` e o gunicorn passam por aqui; ``config/celery.py`` é o primeiro a definir."""

    result = _run("import os, config; print(os.environ['DJANGO_SETTINGS_MODULE'])")
    assert result.stdout.strip() == PRODUCTION, result.stderr


@pytest.mark.parametrize("module", ["wsgi", "asgi"])
def test_server_refuses_to_start_without_production_secrets(module):
    """A chave vazia vale mais que a de um ``.env`` local, então o teste não depende dele."""

    result = _run(f"import config.{module}", SECRET_KEY="", ALLOWED_HOSTS="api.example.test")
    assert result.returncode != 0
    assert "ImproperlyConfigured" in result.stderr
    assert "SECRET_KEY" in result.stderr


def test_explicit_choice_still_wins():
    result = _run("import os, config; print(os.environ['DJANGO_SETTINGS_MODULE'])", DJANGO_SETTINGS_MODULE="config.settings.test")
    assert result.stdout.strip() == "config.settings.test", result.stderr


@pytest.mark.parametrize(
    ("name", "line"),
    [
        ("Dockerfile", rf"^ENV DJANGO_SETTINGS_MODULE={PRODUCTION}$"),
        ("startup.sh", rf"^export DJANGO_SETTINGS_MODULE={PRODUCTION}$"),
        ("config/wsgi.py", rf'setdefault\("DJANGO_SETTINGS_MODULE", "{PRODUCTION}"\)'),
        ("config/asgi.py", rf'setdefault\("DJANGO_SETTINGS_MODULE", "{PRODUCTION}"\)'),
    ],
)
def test_server_entrypoints_choose_production(name, line):
    assert re.search(line, (BACKEND / name).read_text(encoding="utf-8"), re.MULTILINE)
