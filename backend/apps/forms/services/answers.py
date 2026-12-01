"""Conferência de uma resposta contra a pergunta, com mensagem para quem responde."""

from __future__ import annotations

from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Any

from django.core.exceptions import ValidationError
from django.utils import timezone

from apps.forms.models import FieldType, FormField

MAX_TEXT = 10_000
SHORT_TEXT = 255


class FormAnswerError(ValidationError):
    """Resposta que não serve; ``field_id`` diz em qual pergunta."""

    def __init__(self, message: str, field_id: int) -> None:
        super().__init__(message)
        self.field_id = field_id


def is_empty(value: Any) -> bool:
    """Zero e falso são respostas."""

    return value is None or (isinstance(value, str) and not value.strip()) or (isinstance(value, (list, dict)) and not value)


def _text(value: Any, limit: int) -> str:
    if not isinstance(value, str):
        raise ValidationError("Escreva a resposta em texto.")
    if len(value) > limit:
        raise ValidationError(f"Use até {limit} caracteres.")
    return value.strip()


def _option(value: Any, config: dict) -> str:
    options = [str(item) for item in config.get("options") or []]
    if isinstance(value, str) and value in options:
        return value
    if config.get("allow_other") and isinstance(value, str):
        return _text(value, SHORT_TEXT)
    raise ValidationError("Escolha uma das opções.")


def _number(value: Any, config: dict, *, low: Any = None, high: Any = None) -> int | float:
    try:
        number = Decimal(str(value).strip().replace(",", "."))
    except InvalidOperation as exc:
        raise ValidationError("Informe um número.") from exc
    if isinstance(value, bool) or not number.is_finite():
        raise ValidationError("Informe um número.")
    low, high = config.get("min", low), config.get("max", high)
    if low is not None and number < Decimal(str(low)):
        raise ValidationError(f"O menor valor é {low}.")
    if high is not None and number > Decimal(str(high)):
        raise ValidationError(f"O maior valor é {high}.")
    return int(number) if number == number.to_integral_value() else float(number)


def _date(value: Any, config: dict) -> str:
    try:
        day = date.fromisoformat(value) if isinstance(value, str) else None
    except ValueError:
        day = None
    if day is None:
        raise ValidationError("Informe uma data válida.")
    today = timezone.localdate()
    if config.get("allow_future") is False and day > today:
        raise ValidationError("A data não pode estar no futuro.")
    if config.get("allow_past") is False and day < today:
        raise ValidationError("A data não pode estar no passado.")
    return day.isoformat()


def clean_answer(field: FormField, value: Any) -> Any:
    """Valor pronto para gravar, ou ``FormAnswerError``."""

    config = field.config if isinstance(field.config, dict) else {}
    try:
        if field.type == FieldType.CHECKBOX:
            if not isinstance(value, list):
                raise ValidationError("Escolha entre as opções.")
            return list(dict.fromkeys(_option(item, config) for item in value))
        if field.type in {FieldType.RADIO, FieldType.SELECT}:
            return _option(value, config)
        if field.type == FieldType.SCALE:
            return _number(value, config, low=1, high=10)
        if field.type == FieldType.NUMBER:
            return _number(value, config)
        if field.type == FieldType.DATE:
            return _date(value, config)
        return _text(value, MAX_TEXT)
    except ValidationError as exc:
        raise FormAnswerError(exc.messages[0], field.pk) from exc


__all__ = ["FormAnswerError", "clean_answer", "is_empty"]
