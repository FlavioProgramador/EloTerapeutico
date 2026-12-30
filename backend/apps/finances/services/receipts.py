"""Recibo de pagamento em PDF, emitido em nome do profissional da cobrança.

O recibo é um documento do módulo de documentos (numeração sequencial,
armazenamento privado, link de acesso e portal do paciente) e há um por
cobrança. Quem pagou é o responsável financeiro, o responsável legal ou o
próprio paciente, nessa ordem; o paciente é sempre o beneficiário.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.finances.models import FinancialTransaction
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.users.services.settings import professional_registration

UNITS = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove"]
TEENS = ["dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"]
TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"]
HUNDREDS = [
    "",
    "cento",
    "duzentos",
    "trezentos",
    "quatrocentos",
    "quinhentos",
    "seiscentos",
    "setecentos",
    "oitocentos",
    "novecentos",
]


def _below_thousand(number: int) -> str:
    if number == 0:
        return ""
    if number == 100:
        return "cem"
    parts = []
    hundreds, rest = divmod(number, 100)
    if hundreds:
        parts.append(HUNDREDS[hundreds])
    if 10 <= rest < 20:
        parts.append(TEENS[rest - 10])
    else:
        tens, units = divmod(rest, 10)
        if tens:
            parts.append(TENS[tens])
        if units:
            parts.append(UNITS[units])
    return " e ".join(parts)


def _integer_in_words(number: int) -> str:
    """Inteiro por extenso (até centenas de milhões), com o "e" da norma: mil e duzentos, mil duzentos e dez."""

    if number == 0:
        return "zero"
    millions, rest = divmod(number, 1_000_000)
    thousands, units = divmod(rest, 1000)
    groups: list[tuple[int, str]] = []
    if millions:
        groups.append((millions, "um milhão" if millions == 1 else f"{_below_thousand(millions)} milhões"))
    if thousands:
        groups.append((thousands, "mil" if thousands == 1 else f"{_below_thousand(thousands)} mil"))
    if units:
        groups.append((units, _below_thousand(units)))
    if len(groups) == 1:
        return groups[0][1]
    *head, (last_value, last_text) = groups
    connector = " e " if last_value < 100 or last_value % 100 == 0 else " "
    return " ".join(text for _, text in head) + connector + last_text


def amount_in_words(value: Decimal) -> str:
    """R$ por extenso: 150,50 -> "cento e cinquenta reais e cinquenta centavos"."""

    value = Decimal(value).quantize(Decimal("0.01"))
    reais = int(value)
    centavos = int((value - reais) * 100)
    parts = []
    if reais:
        words = _integer_in_words(reais)
        suffix = "real" if reais == 1 else "reais"
        if reais % 1_000_000 == 0:
            suffix = "de reais"
        parts.append(f"{words} {suffix}")
    if centavos:
        parts.append(f"{_integer_in_words(centavos)} {'centavo' if centavos == 1 else 'centavos'}")
    return " e ".join(parts) if parts else "zero reais"


def digits(value: str | None) -> str:
    return re.sub(r"\D", "", value or "")


def format_cpf(value: str) -> str:
    value = digits(value)
    if len(value) != 11:
        return value
    return f"{value[:3]}.{value[3:6]}.{value[6:9]}-{value[9:]}"


@dataclass(frozen=True)
class Person:
    name: str
    cpf: str


def payer_and_beneficiary(patient) -> tuple[Person, Person]:
    beneficiary = Person(patient.full_name, digits(patient.cpf))
    if digits(patient.financial_responsible_cpf):
        return Person(patient.financial_responsible_name or patient.full_name, digits(patient.financial_responsible_cpf)), beneficiary
    if digits(patient.guardian_cpf):
        return Person(patient.guardian_name or patient.full_name, digits(patient.guardian_cpf)), beneficiary
    return beneficiary, beneficiary


def professional_cpf(therapist) -> str:
    practice = getattr(therapist, "practice_settings", None)
    document = digits(getattr(practice, "document", ""))
    return document if len(document) == 11 else ""


def receipt_problems(financial_transaction: FinancialTransaction) -> list[str]:
    problems = []
    if financial_transaction.transaction_type != FinancialTransaction.TransactionType.INCOME:
        problems.append("Recibo é só para receitas.")
    if financial_transaction.patient_id is None:
        problems.append("A cobrança não tem paciente.")
    if not financial_transaction.paid_amount or financial_transaction.payment_status not in {
        FinancialTransaction.PaymentStatus.PAID,
        FinancialTransaction.PaymentStatus.PARTIAL,
    }:
        problems.append("Só dá para emitir recibo de valor já recebido.")
    return problems


def _receipt_html(*, financial_transaction, number: str) -> str:
    from apps.finances.services.online_payments import charge_title

    therapist = financial_transaction.therapist
    payer, beneficiary = payer_and_beneficiary(financial_transaction.patient)
    paid_at = timezone.localtime(financial_transaction.paid_at) if financial_transaction.paid_at else timezone.now()
    amount = Decimal(financial_transaction.paid_amount)
    amount_text = f"R$ {amount:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")
    practice = getattr(therapist, "practice_settings", None)
    clinic = get_clinic_profile(financial_transaction.organization)
    address = clinic.address or getattr(practice, "address", None) or {}
    city = address.get("city") or address.get("cidade") or ""
    e = html.escape
    payer_line = f"{e(payer.name)}" + (f", CPF {e(format_cpf(payer.cpf))}" if payer.cpf else "")
    service = e(charge_title(financial_transaction))
    beneficiary_line = ""
    if payer != beneficiary:
        beneficiary_line = (
            f" O serviço foi prestado a <strong>{e(beneficiary.name)}</strong>"
            + (f", CPF {e(format_cpf(beneficiary.cpf))}" if beneficiary.cpf else "")
            + "."
        )
    cpf_text = format_cpf(professional_cpf(therapist))
    registration = professional_registration(therapist)
    return (
        f"<h1>Recibo</h1>"
        f"<p class=\"amount\"><strong>{e(amount_text)}</strong></p>"
        f"<p>Recebi de <strong>{payer_line}</strong> a importância de <strong>{e(amount_text)}</strong> "
        f"({e(amount_in_words(amount))}), referente a {service.lower()}.{beneficiary_line}</p>"
        f"<p>Pagamento recebido em {paid_at:%d/%m/%Y}.</p>"
        f"<p class=\"issuer\">{e(therapist.full_name)}"
        + (f"<br>CPF {e(cpf_text)}" if cpf_text else "")
        + (f"<br>{e(registration)}" if registration else "")
        + "</p>"
        + (f"<p>{e(city)}, {timezone.localdate():%d/%m/%Y}.</p>" if city else f"<p>{timezone.localdate():%d/%m/%Y}.</p>")
        + f"<p class=\"note\">Recibo nº {e(number)}.</p>"
    )


def _receipt_key(financial_transaction: FinancialTransaction) -> str:
    return f"receipt:{financial_transaction.pk}"


def has_issued_receipt(financial_transaction: FinancialTransaction) -> bool:
    from apps.documents.models import GeneratedDocument

    return GeneratedDocument.objects.filter(
        organization_id=financial_transaction.organization_id,
        idempotency_key=_receipt_key(financial_transaction),
    ).exists()


def issue_receipt(*, financial_transaction: FinancialTransaction):
    """Cria (ou devolve) o recibo da cobrança e gera o PDF."""

    from apps.documents.models import DocumentTemplate, GeneratedDocument
    from apps.documents.services.pdf_generation import generate_pdf
    from apps.documents.services.sequences import reserve_document_number

    problems = receipt_problems(financial_transaction)
    if problems:
        raise ValidationError(problems)
    therapist = financial_transaction.therapist
    key = _receipt_key(financial_transaction)
    with transaction.atomic():
        document = GeneratedDocument.objects.filter(
            organization=financial_transaction.organization, idempotency_key=key
        ).first()
        if document is None:
            number = reserve_document_number(owner=therapist, organization=financial_transaction.organization)
            document = GeneratedDocument.objects.create(
                organization=financial_transaction.organization,
                owner=therapist,
                professional=therapist,
                patient=financial_transaction.patient,
                template=None,
                title=f"Recibo {number}",
                document_type=DocumentTemplate.DocumentType.RECEIPT,
                category="recibo",
                document_number=number,
                template_name_snapshot="Recibo de pagamento",
                template_content_snapshot="",
                include_professional_identification_snapshot=True,
                include_clinic_identification_snapshot=True,
                requires_signature_snapshot=True,
                rendered_content=_receipt_html(financial_transaction=financial_transaction, number=number),
                context_snapshot="{}",
                professional_name_snapshot=therapist.full_name,
                professional_registration_snapshot=professional_registration(therapist),
                idempotency_key=key,
            )
    if not (document.status == GeneratedDocument.Status.COMPLETED and document.pdf_file):
        # Gera em nome do profissional emissor: a permissão de quem pediu já foi checada na view.
        document = generate_pdf(document=document, actor=therapist)
    return document
