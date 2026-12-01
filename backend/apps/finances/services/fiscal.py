"""Casos de uso de nota fiscal e Receita Saúde."""

from __future__ import annotations

import csv
from datetime import date
from io import StringIO
from typing import Any

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.finances.models import FinancialTransaction, FiscalDocument, FiscalSettings, ReceitaSaudeSettings
from apps.finances.selectors.fiscal import invoice_checklist
from apps.finances.services.exports import _safe_csv_cell
from apps.organizations.models import Organization
from apps.organizations.services.audit import audit_organization_action
from apps.organizations.services.clinic import update_clinic_setup
from apps.records.services.document_upload_security import validate_clinical_document_upload
from apps.records.services.malware_scanning import (
    MalwareScannerProtocolError,
    MalwareScannerUnavailable,
    scan_clinical_file,
)

PAID = {FinancialTransaction.PaymentStatus.PAID, FinancialTransaction.PaymentStatus.PARTIAL}
MAX_FILE_BYTES = 5 * 1024 * 1024


def _audit(*, actor, organization, request, operation: str, action: str = "UPDATE", **extra) -> None:
    # Sem número da nota, valor ou dado do paciente na auditoria.
    audit_organization_action(
        action=action,
        actor=actor,
        organization=organization,
        request=request,
        metadata={"operation": operation, **extra},
    )


@transaction.atomic
def update_fiscal_settings(*, actor, organization, data: dict[str, Any], request=None) -> FiscalSettings:
    FiscalSettings.objects.get_or_create(organization=organization)
    config = FiscalSettings.objects.select_for_update().get(organization=organization)
    was_enabled = config.enabled
    for field, value in data.items():
        setattr(config, field, value)
    if config.enabled and not was_enabled:
        if not all(step["done"] for step in invoice_checklist(organization, config)):
            raise ValidationError({"enabled": "Complete o checklist antes de ativar."})
        update_clinic_setup(
            actor=actor, organization=organization, dismissed=None, does_not_issue_invoices=False, request=request
        )
    elif config.enabled and not (config.service_item or config.national_code):
        raise ValidationError({"service_item": "Com a nota ativada, informe o item ou o código do serviço."})
    config.save()
    _audit(
        actor=actor,
        organization=organization,
        request=request,
        operation="fiscal_settings_updated",
        changed_fields=",".join(sorted(data)),
    )
    return config


@transaction.atomic
def update_receita_saude(*, actor, organization, data: dict[str, Any], request=None) -> ReceitaSaudeSettings:
    config, _ = ReceitaSaudeSettings.objects.update_or_create(
        organization=organization, therapist=actor, defaults=data
    )
    _audit(
        actor=actor,
        organization=organization,
        request=request,
        operation="receita_saude_updated",
        changed_fields=",".join(sorted(data)),
    )
    return config


def _new_invoice(*, actor, charge) -> FiscalDocument:
    if not FiscalSettings.objects.filter(organization=charge.organization, enabled=True).exists():
        raise ValidationError("Ative a nota fiscal em Configurações antes de registrar notas.")
    if (
        charge.transaction_type != FinancialTransaction.TransactionType.INCOME
        or charge.payment_status not in PAID
        or not charge.paid_amount
    ):
        raise ValidationError("Só dá para registrar nota de valor já recebido.")
    return FiscalDocument(
        organization=charge.organization,
        transaction=charge,
        kind=FiscalDocument.Kind.INVOICE,
        recorded_by=actor,
    )


@transaction.atomic
def record_invoice(*, actor, charge, number: str, issued_on: date, link: str = "", request=None) -> FiscalDocument:
    """Marca a cobrança como "nota emitida" ou corrige o que foi registrado.

    Uma nota pode cobrir várias cobranças do mês, por isso o número se repete.
    """

    charge = FinancialTransaction.objects.select_for_update().get(pk=charge.pk)
    # A cobrança travada serializa os dois documentos possíveis.
    document = FiscalDocument.objects.filter(transaction=charge).first()
    if document is not None and document.kind != FiscalDocument.Kind.INVOICE:
        raise ValidationError("Esta cobrança já tem recibo do Receita Saúde. Uma cobrança tem um documento só.")
    document = document or _new_invoice(actor=actor, charge=charge)
    document.number, document.issued_on, document.link = number, issued_on, link
    # Corrigir o registro também atualiza o valor, menos depois de um estorno.
    if charge.payment_status in PAID:
        document.amount = charge.paid_amount
    document.save()
    _audit(
        actor=actor,
        organization=charge.organization,
        request=request,
        operation="invoice_recorded",
        charge=charge.pk,
    )
    return document


def _delete_file(field_file) -> None:
    storage, name = field_file.storage, field_file.name
    transaction.on_commit(lambda: storage.delete(name), robust=True)


@transaction.atomic
def remove_document(*, actor, document: FiscalDocument, request=None) -> None:
    """Desfaz só o registro no Elo. O cancelamento de verdade é no portal oficial."""

    organization, charge, kind = document.organization, document.transaction_id, document.kind
    if document.file:
        _delete_file(document.file)
    document.delete()
    _audit(
        actor=actor,
        organization=organization,
        request=request,
        operation="fiscal_document_removed",
        action="DELETE",
        kind=kind,
        charge=charge,
    )


def _check_pdf(upload) -> None:
    if upload.size > MAX_FILE_BYTES:
        raise ValidationError({"file": "O PDF deve ter até 5 MB."})
    if not str(upload.name or "").lower().endswith(".pdf"):
        raise ValidationError({"file": "Envie a nota em PDF."})
    try:
        validate_clinical_document_upload(upload)
    except ValidationError as exc:
        raise ValidationError({"file": exc.messages}) from exc
    try:
        result = scan_clinical_file(upload)
    except (MalwareScannerUnavailable, MalwareScannerProtocolError) as exc:
        raise ValidationError(
            {"file": "A verificação de arquivos está indisponível. Salve o link da nota por enquanto."}
        ) from exc
    if not result.clean:
        raise ValidationError({"file": "O arquivo foi recusado pela verificação de segurança."})
    upload.seek(0)


def attach_file(*, actor, document: FiscalDocument, upload, request=None) -> FiscalDocument:
    if document.kind != FiscalDocument.Kind.INVOICE:
        raise ValidationError("Só notas fiscais têm arquivo.")
    _check_pdf(upload)
    with transaction.atomic():
        document = FiscalDocument.objects.select_for_update().get(pk=document.pk)
        if document.file:
            _delete_file(document.file)
        document.file.save("nota.pdf", upload, save=True)
        _audit(
            actor=actor,
            organization=document.organization,
            request=request,
            operation="invoice_file_attached",
            charge=document.transaction_id,
        )
    return document


@transaction.atomic
def confirm_receita_saude(*, actor, organization: Organization, export, transaction_ids, request=None) -> int:
    """Registra as cobranças do arquivo que a pessoa já importou no Carnê-Leão."""

    eligible = set(export.transactions) & set(transaction_ids)
    charges = FinancialTransaction.objects.select_for_update().filter(pk__in=eligible, payment_status__in=PAID)
    today = timezone.localdate()
    created = 0
    for charge in charges:
        _, new = FiscalDocument.objects.get_or_create(
            transaction=charge,
            defaults={
                "organization": organization,
                "kind": FiscalDocument.Kind.RECEITA_SAUDE,
                "issued_on": today,
                "amount": charge.paid_amount,
                "recorded_by": actor,
            },
        )
        created += new
    _audit(
        actor=actor, organization=organization, request=request, operation="receita_saude_confirmed", count=created
    )
    return created


CSV_HEADER = [
    "Recebido em",
    "Pagador",
    "CPF",
    "Paciente",
    "Serviço",
    "Valor (R$)",
    "Profissional",
    "Documento",
    "Número",
    "Emitido em",
    "Link",
    "Situação",
]


def _br_date(value: str) -> str:
    return "/".join(reversed(value.split("-")))


def _situation(row: dict[str, Any]) -> str:
    if not row["document"]:
        return "Pendente"
    if row["refunded"]:
        return "Estornada"
    return "Valor alterado" if row["document"]["outdated"] else "Registrada"


def month_csv(rows: list[dict[str, Any]]) -> str:
    """Planilha do mês para a contabilidade."""

    output = StringIO()
    writer = csv.writer(output, delimiter=";")
    writer.writerow(CSV_HEADER)
    for row in rows:
        document = row["document"] or {"kind": "", "number": "", "issued_on": "", "link": ""}
        values = [
            _br_date(row["paid_on"]),
            row["payer_name"],
            row["payer_cpf"],
            row["patient_name"],
            row["title"],
            row["amount"].replace(".", ","),
            row["therapist_name"],
            FiscalDocument.Kind(document["kind"]).label if document["kind"] else "",
            document["number"],
            _br_date(document["issued_on"]),
            document["link"],
            _situation(row),
        ]
        writer.writerow([_safe_csv_cell(value) for value in values])
    return output.getvalue()
