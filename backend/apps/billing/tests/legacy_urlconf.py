"""URLs do projeto com a rota antiga de cobrança ligada, como em ``BILLING_LEGACY_ROUTE_ENABLED=true``."""

from django.urls import include, path

from config.urls import *  # noqa: F403
from config.urls import urlpatterns as project_urlpatterns

urlpatterns = [*project_urlpatterns, path("api/billing/", include("apps.billing.api.legacy.urls"))]
