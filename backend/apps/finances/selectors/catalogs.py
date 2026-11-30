"""Consultas dos cadastros do financeiro."""

from __future__ import annotations

from apps.finances.models import ExpenseCategory, Supplier


def expense_categories(organization=None):
    """As da organização; sem organização na requisição, nenhuma."""

    return ExpenseCategory.objects.filter(organization=organization) if organization else ExpenseCategory.objects.none()


def suppliers(organization=None):
    rows = Supplier.objects.select_related("category")
    return rows.filter(organization=organization) if organization else rows.none()
