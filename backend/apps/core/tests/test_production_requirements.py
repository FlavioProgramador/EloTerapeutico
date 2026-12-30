"""Todo pacote que o sistema importa precisa estar em ``requirements-prod.txt``.

A suíte roda com ``requirements.txt``, que é maior: um pacote esquecido na lista de produção
passaria em todos os outros testes e só falharia no servidor, na hora de usar o recurso.
"""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[3]
# Nome importado → nome do pacote, quando não são iguais.
PACKAGE = {
    "corsheaders": "django-cors-headers",
    "dateutil": "python-dateutil",
    "django_filters": "django-filter",
    "environ": "django-environ",
    "fpdf": "fpdf2",
    "livekit": "livekit-api",
    "rest_framework": "djangorestframework",
    "rest_framework_simplejwt": "djangorestframework-simplejwt",
    "unfold": "django-unfold",
    # Instalados junto de outro pacote da lista.
    "PIL": "fpdf2",
    "asgiref": "django",
    "jwt": "djangorestframework-simplejwt",
    "kombu": "celery",
}
# Só importado com DEBUG ligado.
DEVELOPMENT_ONLY = {"debug_toolbar"}


def _imported_modules() -> dict[str, str]:
    found: dict[str, str] = {}
    for path in [*(BACKEND / "apps").rglob("*.py"), *(BACKEND / "config").rglob("*.py")]:
        if "tests" in path.parts or path.name.startswith("test_"):
            continue
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                names = [node.module]
            else:
                continue
            for name in names:
                found.setdefault(name.split(".")[0], str(path.relative_to(BACKEND)))
    return {
        name: path
        for name, path in found.items()
        if name not in sys.stdlib_module_names and name not in {"apps", "config"} | DEVELOPMENT_ONLY
    }


def _normalized(name: str) -> str:
    return name.lower().replace("_", "-")


def test_every_import_is_installed_in_production():
    lines = (BACKEND / "requirements-prod.txt").read_text(encoding="utf-8").splitlines()
    installed = {_normalized(match[0]) for line in lines if (match := re.match(r"[A-Za-z0-9._-]+", line))}
    missing = {
        name: path for name, path in _imported_modules().items() if _normalized(PACKAGE.get(name, name)) not in installed
    }
    assert not missing, f"Falta em requirements-prod.txt: {missing}"
