"""Arquivo mensal para "Importar Escrituração" do Carnê-Leão Web (recibos do Receita Saúde).

Leiaute conferido no modelo oficial da Receita ("Modelo de arquivo para recibos
do Receita Saúde.csv", pacote escrituracao-carne-leao.zip): sem cabeçalho,
campos separados por ponto e vírgula, Windows-1252, até 1.000 linhas. Cada
linha tem 16 campos:

    data;R01.001.001;ocupação;valor;;descrição;PF;CPF pagador;CPF beneficiário;;;;;S;CPF profissional;registro

Ao importar, o Carnê-Leão lança o rendimento e emite o recibo do Receita Saúde.
O CPF do profissional precisa ser o mesmo do login no Carnê-Leão, por isso o
arquivo é sempre de um profissional só (quem está exportando).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from django.utils import timezone

from apps.finances.models import FinancialTransaction, FiscalDocument
from apps.finances.selectors.fiscal import receita_saude_settings
from apps.finances.services.receipts import digits, payer_and_beneficiary, professional_cpf

INCOME_CODE = "R01.001.001"
MAX_LINES = 1000
# Ocupações aceitas no Receita Saúde (tabela de ocupações do Carnê-Leão).
OCCUPATIONS = {
    "255": "Psicólogo",
    "225": "Médico",
    "226": "Odontólogo",
    "230": "Fonoaudiólogo",
    "231": "Fisioterapeuta",
    "232": "Terapeuta ocupacional",
}


@dataclass
class MonthExport:
    year: int
    month: int
    lines: list[list[str]] = field(default_factory=list)
    total: Decimal = Decimal("0")
    blocking: list[str] = field(default_factory=list)
    skipped: list[dict[str, object]] = field(default_factory=list)
    # Cobranças das linhas, na mesma ordem.
    transactions: list[int] = field(default_factory=list)
    with_invoice: int = 0
    confirmed: int = 0

    @property
    def can_download(self) -> bool:
        return not self.blocking and bool(self.lines)


def _clean(text: str, limit: int) -> str:
    return re.sub(r"[;\r\n\"]+", " ", text or "").strip()[:limit]


def _money(value: Decimal) -> str:
    return f"{Decimal(value).quantize(Decimal('0.01')):.2f}".replace(".", ",")


def paid_in_month(*, organization, therapist, year: int, month: int):
    start = timezone.make_aware(timezone.datetime(year, month, 1))
    end = timezone.make_aware(timezone.datetime(year + (month == 12), month % 12 + 1, 1))
    return (
        FinancialTransaction.objects.filter(
            organization=organization,
            therapist=therapist,
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            payment_status__in=[FinancialTransaction.PaymentStatus.PAID, FinancialTransaction.PaymentStatus.PARTIAL],
            paid_at__gte=start,
            paid_at__lt=end,
            paid_amount__gt=0,
            patient__isnull=False,
        )
        .select_related("patient", "appointment", "fiscal_document")
        .order_by("paid_at", "pk")
    )


def build_month(*, organization, therapist, year: int, month: int, occupation: str) -> MonthExport:
    from apps.finances.services.online_payments import charge_title

    export = MonthExport(year=year, month=month)
    if occupation not in OCCUPATIONS:
        export.blocking.append("Escolha a ocupação aceita no Receita Saúde.")
    if not receita_saude_settings(organization=organization, therapist=therapist).enabled:
        export.blocking.append("O Receita Saúde está desligado em Configurações → Receita Saúde.")
    own_cpf = professional_cpf(therapist)
    if not check_cpf(own_cpf):
        export.blocking.append(
            "Informe seu CPF em Configurações → Receita Saúde: é o CPF do login no Carnê-Leão."
        )
    registration = _clean(getattr(therapist, "crp_number", "") or "", 15)

    for charge in paid_in_month(organization=organization, therapist=therapist, year=year, month=month):
        document = getattr(charge, "fiscal_document", None)
        # Uma cobrança tem nota ou recibo, nunca os dois; e o recibo não se repete.
        if document is not None and document.kind == FiscalDocument.Kind.INVOICE:
            export.with_invoice += 1
            continue
        if document is not None and document.amount == charge.paid_amount:
            export.confirmed += 1
            continue
        payer, beneficiary = payer_and_beneficiary(charge.patient)
        problem = ""
        if document is not None:
            problem = "O valor mudou depois do recibo. Corrija o recibo no Carnê-Leão."
        elif not check_cpf(payer.cpf):
            problem = "CPF de quem pagou ausente ou inválido (responsável financeiro ou paciente)."
        elif not check_cpf(beneficiary.cpf):
            problem = "CPF do paciente ausente ou inválido."
        if problem:
            export.skipped.append(
                {"transaction_id": charge.pk, "patient": charge.patient.full_name, "amount": str(charge.paid_amount), "problem": problem}
            )
            continue
        paid_on: date = timezone.localtime(charge.paid_at).date()
        export.lines.append(
            [
                f"{paid_on:%d/%m/%Y}",
                INCOME_CODE,
                occupation,
                _money(charge.paid_amount),
                "",
                _clean(charge_title(charge) if charge.appointment_id else f"{charge_title(charge)} em {paid_on:%d/%m/%Y}", 255),
                "PF",
                payer.cpf,
                beneficiary.cpf,
                "",
                "",
                "",
                "",
                "S",
                own_cpf,
                registration,
            ]
        )
        export.transactions.append(charge.pk)
        export.total += Decimal(charge.paid_amount)
    if len(export.lines) > MAX_LINES:
        export.blocking.append(f"O Carnê-Leão aceita até {MAX_LINES} linhas por arquivo.")
    return export


def render_file(export: MonthExport) -> bytes:
    content = "\r\n".join(";".join(line) for line in export.lines) + "\r\n"
    return content.encode("cp1252", errors="replace")


def check_cpf(value: str) -> bool:
    """Dígitos verificadores do CPF (a Receita recusa CPF inválido)."""

    value = digits(value)
    if len(value) != 11 or value == value[0] * 11:
        return False
    for size in (9, 10):
        total = sum(int(value[i]) * (size + 1 - i) for i in range(size))
        if (total * 10) % 11 % 10 != int(value[size]):
            return False
    return True
