"""Cadastros iniciais de uma organização nova."""

from __future__ import annotations


def seed_catalogs(organization) -> None:
    from apps.finances.services.catalogs import seed_finance_catalogs
    from apps.scheduling.services.catalogs import seed_agenda_catalogs

    seed_agenda_catalogs(organization)
    seed_finance_catalogs(organization)
