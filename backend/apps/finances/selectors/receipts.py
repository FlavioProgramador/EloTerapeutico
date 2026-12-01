"""Recebimentos no dia e na forma em que aconteceram."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime
from decimal import Decimal
from typing import Any, NamedTuple

from apps.finances.models import FinancialTransaction, PaymentReceipt


class Receipt(NamedTuple):
    transaction_id: int
    paid_at: datetime
    payment_method: str
    amount: Decimal


def receipts_of(rows: list[dict[str, Any]]) -> list[Receipt]:
    """Recebimentos destes lançamentos (linhas de ``values``, já restritas a quem pode ver).

    O que não tem linha própria (pago antes da tabela) vale na data do lançamento.
    """

    status = FinancialTransaction.PaymentStatus
    paid = [row for row in rows if row["payment_status"] in {status.PAID, status.PARTIAL} and row["paid_at"]]
    entries = [
        Receipt(*item)
        for item in PaymentReceipt.objects.filter(
            financial_transaction_id__in=[row["id"] for row in paid]
        ).values_list("financial_transaction_id", "paid_at", "payment_method", "amount")
    ]
    known: dict[int, Decimal] = defaultdict(Decimal)
    for entry in entries:
        known[entry.transaction_id] += entry.amount
    for row in paid:
        total = row["paid_amount"] or (row["amount"] if row["payment_status"] == status.PAID else Decimal("0"))
        missing = total - known[row["id"]]
        if missing > 0:
            entries.append(Receipt(row["id"], row["paid_at"], row["payment_method"], missing))
    return entries
