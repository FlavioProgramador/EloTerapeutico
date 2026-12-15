"""Formatação de valores exibidos nos relatórios."""

from decimal import Decimal

from apps.patients.models import Patient


def decimal_to_number(value: Decimal | int | float | None) -> float:
    if value is None:
        return 0.0
    return float(value)


def payer_label(payer_type: str | None, insurance_name: str | None) -> str:
    """Convênio a partir das colunas do paciente; sem paciente, as duas vêm nulas."""

    if payer_type is None:
        return "Sem convenio"
    if payer_type == Patient.PayerType.INSURANCE:
        return insurance_name or "Sem convenio"
    return "Particular"


def insurance_label(patient: Patient | None) -> str:
    return payer_label(patient.payer_type, patient.insurance_name) if patient else payer_label(None, None)
