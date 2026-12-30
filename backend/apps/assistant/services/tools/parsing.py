"""Leitura dos argumentos que o modelo envia e formatação de datas."""

from __future__ import annotations

import re
import unicodedata
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from django.utils import timezone

from ..context import WEEKDAYS
from .base import MAX_RANGE_DAYS, ToolError


def fold(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text or "")
    return "".join(char for char in normalized if not unicodedata.combining(char)).lower()


def _clean(value, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def _date(value, label: str, *, default: date | None = None) -> date:
    if not value:
        if default is None:
            raise ToolError(f"Informe {label} no formato AAAA-MM-DD.")
        return default
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError as exc:
        raise ToolError(f"{label} inválida: use AAAA-MM-DD.") from exc


def _time(value) -> time:
    match = re.fullmatch(r"(\d{1,2})[:h](\d{2})?", str(value or "").strip().lower())
    if not match:
        raise ToolError("Hora inválida: use HH:MM, por exemplo 14:30.")
    hour, minute = int(match.group(1)), int(match.group(2) or 0)
    if hour > 23 or minute > 59:
        raise ToolError("Hora inválida: use HH:MM, por exemplo 14:30.")
    return time(hour, minute)


def _range(args: dict, *, back: int = 0, ahead: int = 30) -> tuple[date, date]:
    today = timezone.localdate()
    start = _date(args.get("de"), "a data inicial", default=today - timedelta(days=back))
    end = _date(args.get("ate"), "a data final", default=today + timedelta(days=ahead))
    if end < start:
        start, end = end, start
    if (end - start).days > MAX_RANGE_DAYS:
        raise ToolError("Período longo demais: use até 13 meses.")
    return start, end


def _aware(day: date, moment: time = time(0, 0)) -> datetime:
    return timezone.make_aware(datetime.combine(day, moment))


def _when(value: datetime) -> str:
    local = timezone.localtime(value)
    return f"{WEEKDAYS[local.weekday()]} {local:%d/%m/%Y %H:%M}"


def _given(value) -> bool:
    """Informado de verdade: zero conta como informado e precisa ser recusado, não trocado pelo padrão."""

    return value is not None and str(value).strip() != ""


def _amount(value) -> Decimal:
    text = str(value if value is not None else "").strip().replace("R$", "").replace(" ", "")
    if "," in text:
        text = text.replace(".", "").replace(",", ".")
    try:
        amount = Decimal(text).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError) as exc:
        raise ToolError("Valor inválido: use número, por exemplo 150.00.") from exc
    if amount <= 0 or amount > Decimal("9999999.99"):
        raise ToolError("O valor precisa ser maior que zero.")
    return amount


def _pick_by_name(items: list[tuple[str, Any]], wanted: str, *, what: str) -> Any:
    """Acha um item pelo nome (sem acento, parcial). Ambíguo ou vazio devolve a lista."""

    if not items:
        raise ToolError(f"Não há {what} disponível para você.")
    names = ", ".join(f'"{name}"' for name, _ in items[:20])
    needle = fold(wanted.strip())
    if not needle:
        raise ToolError(f"Diga qual {what}. Disponíveis: {names}.")
    exact = [item for name, item in items if fold(name) == needle]
    found = exact or [item for name, item in items if needle in fold(name)]
    if len(found) == 1:
        return found[0]
    if not found:
        raise ToolError(f"Nenhum {what} com esse nome. Disponíveis: {names}.")
    raise ToolError(f"Mais de um {what} combina. Pergunte qual: {names}.")
