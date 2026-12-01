"""Leituras dos dados da clínica e dos feriados."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date

from apps.organizations.models import ClinicHoliday, ClinicProfile


def get_clinic_profile(organization) -> ClinicProfile:
    """Perfil salvo ou os padrões em memória (não grava nada)."""

    profile = ClinicProfile.objects.filter(organization=organization).first() or ClinicProfile()
    profile.organization = organization
    return profile


def holidays_on(organization, days: Iterable[date]) -> list[tuple[date, ClinicHoliday]]:
    rows = list(ClinicHoliday.objects.filter(organization=organization))
    return [(day, row) for day in sorted(set(days)) for row in rows if row.matches(day)]


def closed_days(organization, days: Iterable[date]) -> set[date]:
    return {day for day, row in holidays_on(organization, days) if row.is_closed}
