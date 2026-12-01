"""Cadastros iniciais do financeiro."""

from __future__ import annotations

from typing import Any

from apps.finances.models import ExpenseCategory, Supplier

DEFAULT_EXPENSE_CATEGORIES = (
    ("Água", "Conta de água e esgoto", "#3B82F6", "utilities"),
    ("Aluguel", "Aluguel do espaço", "#EF4444", "rent"),
    ("Condomínio", "Taxa de condomínio", "#EC4899", "rent"),
    ("Energia elétrica", "Conta de luz", "#F59E0B", "utilities"),
    ("Impostos", "Tributos e taxas", "#DC2626", "taxes"),
    ("Internet e telefone", "Serviços de comunicação", "#8B5CF6", "utilities"),
    ("Manutenção", "Reparos e consertos", "#F97316", "services"),
    ("Marketing", "Divulgação e anúncios", "#14B8A6", "marketing"),
    ("Material de escritório", "Papelaria e suprimentos", "#0D9488", "material"),
    ("Material de limpeza", "Produtos de limpeza", "#06B6D4", "material"),
    ("Outros", "Despesas diversas", "#64748B", "other"),
    ("Repasses", "Repasse aos profissionais", "#0EA5E9", "services"),
    ("Software e assinaturas", "Sistemas e serviços digitais", "#6366F1", "software"),
)


def seed_finance_catalogs(organization) -> None:
    ExpenseCategory.objects.bulk_create(
        [
            ExpenseCategory(
                organization=organization, name=name, description=description, color=color, kind=kind, is_system=True
            )
            for name, description, color, kind in DEFAULT_EXPENSE_CATEGORIES
        ]
    )


def update_supplier_bank(*, supplier: Supplier, data: dict[str, Any]) -> Supplier:
    for field, value in data.items():
        setattr(supplier, field, value)
    supplier.save(update_fields=[*data, "updated_at"])
    return supplier
