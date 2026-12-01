"""Leituras de nota fiscal e Receita Saúde, por organização e papel."""

from __future__ import annotations

from datetime import date
from typing import Any

from django.db.models import Q

from apps.finances.models import FinancialTransaction, FiscalDocument, FiscalSettings, ReceitaSaudeSettings
from apps.finances.selectors.financial_transactions import transactions_accessible_to
from apps.finances.selectors.payouts import month_bounds, organization_tz
from apps.organizations.selectors.clinic import get_clinic_profile
from apps.patients.models import Patient


def fiscal_settings(organization) -> FiscalSettings:
    return FiscalSettings.objects.filter(organization=organization).first() or FiscalSettings(
        organization=organization
    )


def receita_saude_settings(*, organization, therapist) -> ReceitaSaudeSettings:
    return ReceitaSaudeSettings.objects.filter(
        organization=organization, therapist=therapist
    ).first() or ReceitaSaudeSettings(organization=organization, therapist=therapist)


def invoice_checklist(organization, config: FiscalSettings) -> list[dict[str, Any]]:
    profile = get_clinic_profile(organization)
    return [
        {"id": "document", "done": bool(organization.document)},
        {"id": "city", "done": bool(profile.ibge_city_code)},
        {"id": "regime", "done": bool(profile.tax_regime)},
        {"id": "service", "done": bool(config.service_item or config.national_code)},
        {"id": "enabled", "done": config.enabled},
    ]


def _accessible(*, user, organization, membership):
    return transactions_accessible_to(user, organization=organization, membership=membership).filter(
        transaction_type=FinancialTransaction.TransactionType.INCOME
    )


def charge_for(*, user, organization, membership, pk: int):
    return _accessible(user=user, organization=organization, membership=membership).filter(pk=pk).first()


def document_for(*, user, organization, membership, pk: int):
    charges = _accessible(user=user, organization=organization, membership=membership).filter(pk=pk)
    return FiscalDocument.objects.filter(transaction__in=charges.values("pk")).select_related("transaction").first()


def month_charges(*, user, organization, membership, month: date):
    """Recebidas no mês. Estornadas só aparecem quando já têm documento, para lembrar do cancelamento."""

    start, end = month_bounds(organization=organization, month=month)
    status = FinancialTransaction.PaymentStatus
    return (
        _accessible(user=user, organization=organization, membership=membership)
        .filter(paid_at__gte=start, paid_at__lt=end, paid_amount__gt=0)
        .filter(
            Q(payment_status__in=[status.PAID, status.PARTIAL])
            | Q(payment_status=status.REFUNDED, fiscal_document__isnull=False)
        )
        .select_related("fiscal_document", "appointment__service_type")
        .order_by("paid_at", "pk")
    )


def charge_row(charge, *, tz, with_cpf: bool) -> dict[str, Any]:
    from apps.finances.services.online_payments import charge_title
    from apps.finances.services.receipts import format_cpf, payer_and_beneficiary

    document = getattr(charge, "fiscal_document", None)
    payer = payer_and_beneficiary(charge.patient)[0] if charge.patient_id else None
    return {
        "id": charge.pk,
        "paid_on": charge.paid_at.astimezone(tz).date().isoformat(),
        "amount": str(charge.paid_amount),
        "title": charge_title(charge),
        "patient_name": charge.patient.full_name if charge.patient_id else "",
        "therapist_name": charge.therapist.full_name,
        "payer_name": payer.name if payer else charge.description[:160],
        "payer_cpf": format_cpf(payer.cpf) if payer and with_cpf else "",
        "refunded": charge.payment_status == FinancialTransaction.PaymentStatus.REFUNDED,
        "document": {
            "kind": document.kind,
            "number": document.number,
            "issued_on": document.issued_on.isoformat(),
            "link": document.link,
            "has_file": bool(document.file),
            "amount": str(document.amount),
            "outdated": document.amount != charge.paid_amount,
        }
        if document is not None
        else None,
    }


def month_rows(*, user, organization, membership, month: date, with_cpf: bool) -> list[dict[str, Any]]:
    tz = organization_tz(organization)
    charges = month_charges(user=user, organization=organization, membership=membership, month=month)
    return [charge_row(charge, tz=tz, with_cpf=with_cpf) for charge in charges]


def patients_without_cpf(*, organization, therapist) -> list[dict[str, Any]]:
    """Pacientes ativos do profissional que ficariam fora do arquivo do Carnê-Leão."""

    from apps.finances.services.carne_leao import check_cpf
    from apps.finances.services.receipts import payer_and_beneficiary

    rows = []
    patients = Patient.objects.filter(
        organization=organization, therapist=therapist, is_active=True, deleted_at__isnull=True
    ).order_by("full_name")
    for patient in patients:
        payer, beneficiary = payer_and_beneficiary(patient)
        if not check_cpf(beneficiary.cpf):
            rows.append({"id": patient.pk, "name": patient.full_name, "who": "patient"})
        elif not check_cpf(payer.cpf):
            rows.append({"id": patient.pk, "name": patient.full_name, "who": "payer"})
    return rows
