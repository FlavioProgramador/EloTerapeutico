"""Configuração do domínio de organizações e multi-tenancy."""

from django.apps import AppConfig


class OrganizationsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.organizations"
    verbose_name = "Organizações"

    def ready(self):
        from apps.organizations import receivers  # noqa: F401
