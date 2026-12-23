"""Fixtures compartilhadas pelos testes de prontuário. Só dados fictícios."""

from __future__ import annotations

from datetime import date, timedelta
from types import SimpleNamespace

import pytest
from django.utils import timezone

from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.users.models import User


@pytest.fixture
def make_clinic(db):
    """Cria uma clínica fictícia completa, separada das demais."""

    def build(slug: str) -> SimpleNamespace:
        therapist = User.objects.create_user(
            email=f"terapeuta.{slug}@example.test",
            full_name=f"Terapeuta {slug.title()}",
            password="SenhaFicticia2026!",
            role=User.Role.THERAPIST,
        )
        organization = Organization.objects.create(
            name=f"Clínica {slug.title()}",
            slug=f"clinica-{slug}",
            organization_type=Organization.Type.CLINIC,
            status=Organization.Status.ACTIVE,
            created_by=therapist,
        )
        OrganizationMembership.objects.create(
            organization=organization,
            user=therapist,
            role=OrganizationMembership.Role.THERAPIST,
            status=OrganizationMembership.Status.ACTIVE,
            is_default=True,
        )
        patient = Patient.objects.create(
            organization=organization,
            therapist=therapist,
            full_name=f"Paciente {slug.title()}",
            birth_date=date(1990, 1, 1),
            status=Patient.Status.ACTIVE,
        )
        return SimpleNamespace(therapist=therapist, organization=organization, patient=patient)

    return build


@pytest.fixture
def media_dir(settings, tmp_path):
    """Isola os arquivos do teste para que dê para conferir o que sobrou no disco."""

    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def set_creation_order(*objects) -> None:
    """Fixa a ordem da fila: criados em sequência, dois itens podem ter o mesmo horário."""

    start = timezone.now() - timedelta(hours=1)
    for position, item in enumerate(objects):
        type(item).objects.filter(pk=item.pk).update(created_at=start + timedelta(minutes=position))


def stored_files(root, prefix: str = "") -> list[str]:
    """Caminhos relativos dos arquivos gravados, para achar sobras."""

    return sorted(
        path.relative_to(root).as_posix()
        for path in (root / prefix).rglob("*")
        if path.is_file()
    )
