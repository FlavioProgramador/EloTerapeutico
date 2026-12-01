"""Formatação em português do Brasil para os arquivos exportados.

Os builders devolvem números e datas ISO (contrato da API). Na hora de imprimir,
o leitor espera ``R$ 1.234,56``, ``26/11/2026`` e ``12,5%``.
"""

from __future__ import annotations

from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any


def _decimal(value: Any) -> Decimal | None:
    if value is None or value == "":
        return None
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None


def format_integer(value: Any) -> str:
    number = _decimal(value)
    if number is None:
        return "0"
    return f"{int(number.quantize(Decimal('1'), rounding=ROUND_HALF_UP)):,}".replace(",", ".")


def format_currency(value: Any) -> str:
    """``1234.5`` vira ``R$ 1.234,50``; negativos ficam ``-R$ 50,00``."""

    number = _decimal(value) or Decimal("0")
    number = number.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    sign = "-" if number < 0 else ""
    text = f"{abs(number):,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
    return f"{sign}R$ {text}"


def format_percent(value: Any) -> str:
    number = _decimal(value) or Decimal("0")
    number = number.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    text = f"{number:.1f}".replace(".", ",")
    if text.endswith(",0"):
        text = text[:-2]
    return f"{text}%"


def _parse(value: Any) -> date | datetime | None:
    if isinstance(value, (date, datetime)):
        return value
    if not value:
        return None
    text = str(value)
    try:
        return datetime.fromisoformat(text) if "T" in text else date.fromisoformat(text)
    except ValueError:
        return None


def format_date(value: Any, empty: str = "-") -> str:
    parsed = _parse(value)
    if parsed is None:
        return empty
    return parsed.strftime("%d/%m/%Y")


def format_time(value: Any, empty: str = "-") -> str:
    parsed = _parse(value)
    if not isinstance(parsed, datetime):
        return empty
    return parsed.strftime("%H:%M")


def format_datetime(value: datetime) -> str:
    return value.strftime("%d/%m/%Y às %H:%M")


__all__ = [
    "format_currency",
    "format_date",
    "format_datetime",
    "format_integer",
    "format_percent",
    "format_time",
]
