"""Validadores reutilizáveis pelos domínios da aplicação."""

import re

from django.core.exceptions import ValidationError


def validate_cpf(value: str) -> None:
    cpf = re.sub(r"\D", "", value)
    if len(cpf) != 11:
        raise ValidationError("CPF deve conter 11 dígitos.")
    if cpf == cpf[0] * 11:
        raise ValidationError("CPF inválido.")

    first_digit = (sum(int(cpf[i]) * (10 - i) for i in range(9)) * 10) % 11
    if first_digit in (10, 11):
        first_digit = 0
    if first_digit != int(cpf[9]):
        raise ValidationError("CPF inválido.")

    second_digit = (sum(int(cpf[i]) * (11 - i) for i in range(10)) * 10) % 11
    if second_digit in (10, 11):
        second_digit = 0
    if second_digit != int(cpf[10]):
        raise ValidationError("CPF inválido.")


def validate_crp(value: str) -> None:
    if not re.match(r"^\d{2}/\d{4,8}$", value):
        raise ValidationError("CRP inválido. Use o formato XX/XXXXXX (ex: 06/123456).")


def validate_phone(value: str) -> None:
    phone = re.sub(r"\D", "", value)
    if len(phone) not in (10, 11, 13):
        raise ValidationError("Número de telefone inválido. Use o formato (11) 99999-9999.")


def validate_cnpj(value: str) -> None:
    cnpj = re.sub(r"\D", "", value)
    if len(cnpj) != 14:
        raise ValidationError("CNPJ deve conter 14 dígitos.")
    if cnpj == cnpj[0] * 14:
        raise ValidationError("CNPJ inválido.")

    def digit(base: str) -> int:
        weights = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2][-len(base) :]
        remainder = sum(int(n) * w for n, w in zip(base, weights, strict=True)) % 11
        return 0 if remainder < 2 else 11 - remainder

    if digit(cnpj[:12]) != int(cnpj[12]) or digit(cnpj[:13]) != int(cnpj[13]):
        raise ValidationError("CNPJ inválido.")


def validate_cpf_or_cnpj(value: str) -> None:
    digits = re.sub(r"\D", "", value)
    if len(digits) == 11:
        validate_cpf(digits)
    elif len(digits) == 14:
        validate_cnpj(digits)
    else:
        raise ValidationError("Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).")


def validate_professional_registration(value: str) -> None:
    """Número de conselho (CRP, CRM, CREFITO, CRFa...): letras, números e / . -."""

    if not re.match(r"^[0-9A-Za-z][0-9A-Za-z./ -]{1,23}$", value.strip()):
        raise ValidationError("Registro inválido. Use só números, letras, barra, ponto ou hífen.")


def validate_timezone_name(value: str) -> None:
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    try:
        ZoneInfo(value)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValidationError("Fuso horário inválido.") from exc
