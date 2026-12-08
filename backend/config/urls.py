from django.conf import settings
from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import (
    SpectacularAPIView,
    SpectacularRedocView,
    SpectacularSwaggerView,
)

from apps.billing.api.legacy.routes import legacy_billing_route_enabled

api_v1_patterns = [
    path("auth/", include("apps.users.urls")),
    path("organizations/", include("apps.organizations.api.v1.urls")),
    path(
        "organization-invitations/accept/",
        include("apps.organizations.api.v1.public_urls"),
    ),
    path("patients/", include("apps.patients.urls")),
    path("records/", include("apps.records.urls")),
    path("scheduling/", include("apps.scheduling.api.v1.urls")),
    path("finances/", include("apps.finances.api.v1.urls")),
    path("documents/", include("apps.documents.api.v1.urls")),
    path("reports/", include("apps.reports.urls")),
    path("forms/", include("apps.forms.urls")),
    path("billing/", include("apps.billing.api.v1.urls")),
    path("communications/", include("apps.communications.urls")),
    path("assistant/", include("apps.assistant.urls")),
    path("support/", include("apps.support.urls")),
    path("public/communications/", include("apps.communications.urls_public")),
    path("public/payments/", include("apps.finances.api.public_urls")),
    path("public/booking/", include("apps.scheduling.api.public_booking_urls")),
    path("public/calendar/", include("apps.scheduling.api.public_calendar_urls")),
    path("public/metrics/", include("apps.analytics.urls")),
]


def sql_explorer_urlpatterns():
    """Registra as rotas sensíveis somente com a feature flag ativa."""

    if not getattr(settings, "ADMIN_SQL_EXPLORER_ENABLED", False):
        return []

    from apps.core.admin.sql import sql_explorer_view, sql_schema_view

    return [
        path("admin/sql-explorer/", sql_explorer_view, name="sql_explorer"),
        path("admin/sql-schema/", sql_schema_view, name="sql_schema"),
    ]


urlpatterns = [
    *sql_explorer_urlpatterns(),
    path("admin/", admin.site.urls),
    path("api/v1/", include(api_v1_patterns)),
    path("api/health/", include("apps.users.health_urls")),
    path("health/queue/", include("apps.communications.health_urls")),
    path("health/", include("apps.core.api.urls")),
]

# Schema OpenAPI, Swagger e Redoc descrevem a API inteira; ficam fora do ar em
# produção (API_DOCS_ENABLED=False) para não entregar esse mapa a qualquer um.
if getattr(settings, "API_DOCS_ENABLED", False):
    urlpatterns += [
        path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
        path(
            "api/docs/",
            SpectacularSwaggerView.as_view(url_name="schema"),
            name="swagger-ui",
        ),
        path(
            "api/redoc/",
            SpectacularRedocView.as_view(url_name="schema"),
            name="redoc",
        ),
    ]

if legacy_billing_route_enabled():
    urlpatterns.append(path("api/billing/", include("apps.billing.api.legacy.urls")))

if settings.DEBUG and "debug_toolbar" in settings.INSTALLED_APPS:
    import debug_toolbar

    urlpatterns += [path("__debug__/", include(debug_toolbar.urls))]
