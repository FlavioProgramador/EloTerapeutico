"""Settings de desenvolvimento."""

from apps.core.admin_sql_config import configure_unfold_navigation

from .base import *  # noqa
from .celery import *  # noqa

DEBUG = True
AUTH_REQUIRE_SESSION_CLAIM = False
TENANT_ENFORCEMENT_ENABLED = env.bool("TENANT_ENFORCEMENT_ENABLED", default=False)  # noqa: F405
INSTALLED_APPS += ["apps.organizations.apps.OrganizationsConfig"]  # noqa: F405
CORS_ALLOW_HEADERS = [*CORS_ALLOW_HEADERS, "x-organization-id"]  # noqa: F405
REST_FRAMEWORK = {
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "apps.organizations.authentication.TenantSubscriptionJWTAuthentication",
    ),
}

ADMIN_SQL_EXPLORER_ENABLED = env.bool("ADMIN_SQL_EXPLORER_ENABLED", default=False)  # noqa: F405
ADMIN_SQL_EXPLORER_DATABASE_ALIAS = env(  # noqa: F405
    "ADMIN_SQL_EXPLORER_DATABASE_ALIAS",
    default="default",
)
ADMIN_SQL_EXPLORER_MAX_ROWS = env.int("ADMIN_SQL_EXPLORER_MAX_ROWS", default=100)  # noqa: F405
ADMIN_SQL_EXPLORER_TIMEOUT_MS = env.int("ADMIN_SQL_EXPLORER_TIMEOUT_MS", default=2000)  # noqa: F405
ADMIN_SQL_EXPLORER_ALLOWED_TABLES = env.list(  # noqa: F405
    "ADMIN_SQL_EXPLORER_ALLOWED_TABLES",
    default=[],
)
ADMIN_SQL_EXPLORER_PERMISSION = "core.use_sql_explorer"
configure_unfold_navigation(UNFOLD, enabled=ADMIN_SQL_EXPLORER_ENABLED)  # noqa: F405

ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=["localhost", "127.0.0.1", "backend"])  # noqa: F405

# Origens explícitas evitam esconder erros de CORS durante o desenvolvimento.
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = env.list(  # noqa: F405
    "CORS_ALLOWED_ORIGINS",
    default=["http://localhost:3000"],
)
CORS_ALLOW_CREDENTIALS = False

# Banco de dados local (Usa a DATABASE_URL definida no .env, com fallback para SQLite)
DATABASES = {"default": env.db("DATABASE_URL", default="sqlite:///db.sqlite3")}  # noqa: F405
if DATABASES["default"]["ENGINE"].endswith("sqlite3"):
    # O processador de envios e o servidor gravam ao mesmo tempo: espera o
    # bloqueio do SQLite em vez de falhar com "database is locked".
    # IMMEDIATE: uma transação que lê e depois grava não consegue esperar o bloqueio
    # (o SQLite recusa na hora); pegando o bloqueio de escrita no início, o timeout vale.
    DATABASES["default"].setdefault("OPTIONS", {}).update({"timeout": 20, "transaction_mode": "IMMEDIATE"})

# Redis é opcional fora do Docker; quando configurado, cache e Celery usam o mesmo serviço.
_redis_url = env("REDIS_URL", default="")  # noqa: F405
if _redis_url:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": _redis_url,
        }
    }

# E-mail em dev: por padrão só aparece no terminal do backend (nada é entregue).
# Para receber de verdade, defina EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
# e EMAIL_HOST, EMAIL_HOST_USER, EMAIL_HOST_PASSWORD no backend/.env.
EMAIL_BACKEND = env(  # noqa: F405
    "EMAIL_BACKEND", default="django.core.mail.backends.console.EmailBackend"
)

# PDF vazio quando o WeasyPrint não tem Pango (comum no Windows)
PDF_ALLOW_DUMMY_FALLBACK = env.bool("PDF_ALLOW_DUMMY_FALLBACK", default=True)  # noqa: F405

# Desabilitar rate limiting em dev
RATELIMIT_ENABLE = False

# Django Debug Toolbar
INSTALLED_APPS += ["debug_toolbar"]  # noqa
MIDDLEWARE += ["debug_toolbar.middleware.DebugToolbarMiddleware"]  # noqa
INTERNAL_IPS = ["127.0.0.1"]

# Logging detalhado em desenvolvimento
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "{levelname} {asctime} {module} {message}",
            "style": "{",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": "DEBUG",
    },
    "loggers": {
        "django.db.backends": {
            "handlers": ["console"],
            "level": "WARNING",  # Mudar para DEBUG para ver queries SQL
            "propagate": False,
        },
    },
}

API_DOCS_ENABLED = env.bool("API_DOCS_ENABLED", default=True)  # noqa: F405
