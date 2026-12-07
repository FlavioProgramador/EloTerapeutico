"""Auditoria de integridade multi-tenant sem expor dados clínicos."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

from django.apps import apps
from django.core.management.base import BaseCommand, CommandError
from django.db import models
from django.db.models import Count, F, Q
from django.utils import timezone

from apps.organizations.models import Organization, OrganizationMembership

Report = dict[str, Any]

GLOBAL_SCOPE_FLAGS = {
    "documents.documenttemplate": "is_library_template",
    "forms.formtemplate": "is_system_template",
    "communications.communicationtemplate": "is_system_template",
}
# Eventos de conta (cadastro, login) acontecem antes de existir clínica: o
# registro sem organização é esperado e vira alerta, não erro.
ACCOUNT_LEVEL_MODELS = {"audit.auditlog"}


class Command(BaseCommand):
    help = "Verifica ausência de tenant, relações cruzadas e invariantes de memberships."

    def add_arguments(self, parser):
        parser.add_argument("--fail-on-error", action="store_true")
        parser.add_argument("--format", choices=("text", "json"), default="text")
        parser.add_argument("--report-file")

    def handle(self, *args, **options):
        report: Report = {
            "checked_at": timezone.now().isoformat(),
            "errors": [],
            "warnings": [],
            "models": {},
        }
        self._check_memberships(report)
        self._check_tenant_models(report)

        payload = json.dumps(report, ensure_ascii=False, indent=2)
        if options.get("report_file"):
            path = Path(options["report_file"])
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(payload, encoding="utf-8")
        if options["format"] == "json":
            self.stdout.write(payload)
        else:
            self.stdout.write(
                f"Integridade tenant: {len(report['errors'])} erro(s), {len(report['warnings'])} alerta(s)."
            )
            for item in report["errors"]:
                self.stdout.write(self.style.ERROR(f"- {item['code']}: {item['count']}"))
            for item in report["warnings"]:
                self.stdout.write(self.style.WARNING(f"- {item['code']}: {item['count']}"))
        if report["errors"] and options["fail_on_error"]:
            raise CommandError("A auditoria encontrou violações de isolamento por tenant.")

    def _add(self, report: Report, bucket: str, code: str, count: int, model: str = "") -> None:
        if count:
            report[bucket].append({"code": code, "count": count, "model": model})

    def _check_memberships(self, report: Report) -> None:
        organizations_without_owner = (
            Organization.objects.exclude(status=Organization.Status.ARCHIVED)
            .filter(
                ~Q(
                    memberships__role=OrganizationMembership.Role.OWNER,
                    memberships__status=OrganizationMembership.Status.ACTIVE,
                )
            )
            .count()
        )
        duplicate_defaults = (
            OrganizationMembership.objects.filter(is_default=True)
            .values("user_id")
            .annotate(total=Count("pk"))
            .filter(total__gt=1)
            .count()
        )
        active_memberships_in_archived = OrganizationMembership.objects.filter(
            organization__status=Organization.Status.ARCHIVED,
            status=OrganizationMembership.Status.ACTIVE,
        ).count()
        self._add(report, "errors", "ORGANIZATION_WITHOUT_ACTIVE_OWNER", organizations_without_owner)
        self._add(report, "errors", "MULTIPLE_DEFAULT_MEMBERSHIPS", duplicate_defaults)
        self._add(report, "warnings", "ACTIVE_MEMBERSHIP_IN_ARCHIVED_ORGANIZATION", active_memberships_in_archived)

    def _check_tenant_models(self, report: Report) -> None:
        relation_candidates = ("patient", "appointment", "package", "membership")
        ignored_apps = {"organizations", "auth", "contenttypes", "sessions", "admin"}
        for model in apps.get_models():
            if model._meta.app_label in ignored_apps:
                continue
            field_names = {field.name for field in model._meta.get_fields()}
            if "organization" not in field_names:
                continue
            label = model._meta.label_lower
            missing_queryset = model._default_manager.filter(organization__isnull=True)
            global_scope_flag = GLOBAL_SCOPE_FLAGS.get(label)
            if global_scope_flag and global_scope_flag in field_names:
                missing_queryset = missing_queryset.filter(**{global_scope_flag: False})
            missing = missing_queryset.count()
            report["models"][label] = {"without_organization": missing, "cross_tenant": 0}
            if label in ACCOUNT_LEVEL_MODELS:
                self._add(report, "warnings", "ACCOUNT_LEVEL_WITHOUT_ORGANIZATION", missing, label)
            else:
                self._add(report, "errors", "MISSING_ORGANIZATION", missing, label)

            cross_total = 0
            for relation in relation_candidates:
                if relation not in field_names:
                    continue
                related_model = cast(type[models.Model], model._meta.get_field(relation).related_model)
                related_fields = {field.name for field in related_model._meta.get_fields()}
                if "organization" not in related_fields:
                    continue
                # Relação vazia (ex.: agendamento sem pacote) não cruza nada; sem o filtro,
                # o exclude do Django a contaria como cruzada.
                cross_total += (
                    model._default_manager.exclude(organization__isnull=True)
                    .filter(**{f"{relation}__isnull": False})
                    .exclude(**{f"{relation}__organization_id": F("organization_id")})
                    .count()
                )
            report["models"][label]["cross_tenant"] = cross_total
            self._add(report, "errors", "CROSS_TENANT_RELATION", cross_total, label)
