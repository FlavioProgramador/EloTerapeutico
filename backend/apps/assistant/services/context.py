"""Contexto do consultório para a Lia.

Fontes: agenda, financeiro, pacientes, relatórios, documentos, comunicações e
formulários. Regras:
- cada fonte respeita a mesma capacidade que a tela correspondente exige e o
  mesmo recorte de clínica e terapeuta (os seletores das próprias telas);
- prontuário, evoluções, respostas de formulários, conteúdo de documentos e
  texto de mensagens ficam de fora: só metadados (tipo, situação, datas);
- nomes de pacientes nunca vão para o provedor: viram marcadores ``[P1]``,
  ``[P2]``, ligados ao id do paciente em ``patient_refs``.
"""

from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from django.utils import timezone

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited
from apps.organizations.permissions.capabilities import has_capability

SOURCES = {
    "agenda": ("Agenda", "scheduling.view"),
    "financeiro": ("Financeiro", "finances.view"),
    "pacientes": ("Pacientes", "patients.view"),
    "relatorios": ("Relatórios", "reports.view"),
    "documentos": ("Documentos", "documents.view"),
    "comunicacoes": ("Comunicações", "communications.view"),
    "formularios": ("Formulários", "forms.view"),
}
TOKEN_PATTERN = re.compile(r"\[P(\d{1,4})\]")
WEEKDAYS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"]
AGENDA_DAYS_AHEAD = 30
MAX_LINES = 40


def available_sources(membership: OrganizationMembership | None) -> list[dict]:
    return [
        {"key": key, "label": label}
        for key, (label, capability) in SOURCES.items()
        if has_capability(membership, capability)
    ]


@dataclass
class PatientTokens:
    """Marcadores estáveis por conversa: o mesmo paciente é sempre o mesmo [Pn]."""

    refs: dict[str, int] = field(default_factory=dict)

    def token(self, patient_id: int | None) -> str:
        if not patient_id:
            return "sem paciente"
        for token, known in self.refs.items():
            if known == patient_id:
                return f"[{token}]"
        token = f"P{len(self.refs) + 1}"
        self.refs[token] = patient_id
        return f"[{token}]"


def _money(value) -> str:
    amount = Decimal(value or 0).quantize(Decimal("0.01"))
    text = f"{amount:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return f"R$ {text}"


def _month_range(day: date) -> tuple[date, date]:
    start = day.replace(day=1)
    end = (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    return start, end


def _cap(lines: list[str], rows: list[str], more: int) -> list[str]:
    lines.extend(rows)
    if more > 0:
        lines.append(f"- … e mais {more}.")
    return lines


def _agenda(user, organization, membership, tokens: PatientTokens) -> str:
    from apps.scheduling.models import Appointment

    now = timezone.localtime()
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    base = Appointment.objects.filter(organization=organization)
    if is_limited(membership, "scheduling"):
        base = base.filter(therapist=user)

    upcoming = base.filter(start_time__gte=start, start_time__lt=start + timedelta(days=AGENDA_DAYS_AHEAD + 1))
    total = upcoming.count()
    rows = []
    for appointment in upcoming.order_by("start_time")[:MAX_LINES]:
        local = timezone.localtime(appointment.start_time)
        end_local = timezone.localtime(appointment.end_time)
        rows.append(
            f"- {WEEKDAYS[local.weekday()]} {local:%d/%m} {local:%H:%M}-{end_local:%H:%M} · "
            f"{tokens.token(appointment.patient_id)} · {appointment.get_status_display()} · "
            f"{appointment.get_modality_display()}"
        )
    past = base.filter(start_time__gte=start - timedelta(days=30), start_time__lt=start)
    counts = Counter(past.values_list("status", flat=True))
    labels = dict(Appointment.Status.choices)
    history = ", ".join(f"{labels.get(key, key).lower()}: {value}" for key, value in counts.most_common()) or "nenhuma"
    unconfirmed = upcoming.filter(status=Appointment.Status.SCHEDULED).count()

    lines = [
        f"AGENDA (hoje é {WEEKDAYS[now.weekday()]} {now:%d/%m/%Y}, {now:%H:%M}; próximos {AGENDA_DAYS_AHEAD} dias: "
        f"{total} sessão(ões), {unconfirmed} sem confirmação):",
    ]
    if not rows:
        lines.append("- Nenhuma sessão marcada.")
    _cap(lines, rows, total - len(rows))
    lines.append(f"Últimos 30 dias por situação: {history}.")
    return "\n".join(lines)


def _financeiro(user, organization, membership, tokens: PatientTokens) -> str:
    from apps.finances.models import FinancialTransaction, MonthlySubscription
    from apps.finances.selectors import financial_summary
    from apps.finances.selectors.financial_transactions import transactions_accessible_to
    from apps.finances.selectors.monthly_subscriptions import monthly_subscriptions_accessible_to

    today = timezone.localdate()
    lines = ["FINANCEIRO:"]
    month = today
    for label in ("mês atual", "mês anterior", "dois meses atrás"):
        start, end = _month_range(month)
        summary = financial_summary(
            user=user, organization=organization, membership=membership, start_date=start, end_date=end
        )
        lines.append(
            f"- {label} ({start:%m/%Y}): recebido {_money(summary['received'])} "
            f"({summary['received_count']} pagamentos); despesas pagas {_money(summary['paid_expenses'])}; "
            f"a receber {_money(summary['receivable'])}; a pagar {_money(summary['payable'])}; "
            f"vencido {_money(summary['overdue'])}"
        )
        month = start - timedelta(days=1)

    subscriptions = monthly_subscriptions_accessible_to(
        user, organization=organization, status=MonthlySubscription.Status.ACTIVE
    )
    active = list(subscriptions[:200])
    if active:
        total = sum((item.monthly_amount for item in active), Decimal("0"))
        lines.append(f"- Mensalidades ativas: {len(active)}, somando {_money(total)} por mês")

    open_income = transactions_accessible_to(user, organization=organization, membership=membership).filter(
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        payment_status__in=[
            FinancialTransaction.PaymentStatus.PENDING,
            FinancialTransaction.PaymentStatus.PARTIAL,
        ],
        due_date__lte=today + timedelta(days=30),
    )
    total_open = open_income.count()
    rows = []
    for row in open_income.order_by("due_date")[:MAX_LINES]:
        late = " (VENCIDA)" if row.due_date and row.due_date < today else ""
        rows.append(
            f"- {tokens.token(row.patient_id)} · {_money((row.amount or 0) - (row.paid_amount or 0))} · "
            f"vence {row.due_date:%d/%m}{late}"
        )
    if rows:
        lines.append(f"Cobranças em aberto (vencidas ou vencendo em até 30 dias): {total_open}")
        _cap(lines, rows, total_open - len(rows))
    return "\n".join(lines)


def _pacientes(user, organization, membership, tokens: PatientTokens) -> str:
    from apps.patients.models import Patient
    from apps.patients.selectors.patients import patients_accessible_to

    today = timezone.localdate()
    queryset = patients_accessible_to(user, organization=organization, membership=membership)
    active = queryset.filter(status=Patient.Status.ACTIVE).count()
    total = queryset.count()
    new_this_month = queryset.filter(created_at__date__gte=today.replace(day=1)).count()
    birthdays = list(
        queryset.filter(birth_date__month=today.month, status=Patient.Status.ACTIVE).order_by("birth_date__day")[:20]
    )
    lines = [
        "PACIENTES:",
        f"- {active} ativos de {total} cadastrados; {new_this_month} novo(s) este mês",
    ]
    if birthdays:
        lines.append(
            "- Aniversariantes do mês: "
            + ", ".join(f"{tokens.token(p.pk)} dia {p.birth_date:%d}" for p in birthdays)
        )
    return "\n".join(lines)


def _relatorios(user, organization, membership, tokens: PatientTokens) -> str:
    from apps.reports.services import appointments_report, patients_report

    params = {"period": "last_90_days", "page_size": 1, "risk_days": 30}
    appointments = appointments_report(user, params, organization=organization)
    kpis = appointments["kpis"]
    monthly = ", ".join(
        f"{row['label']}: {row['completed']} realizadas/{row['missed']} faltas/{row['cancelled']} canceladas"
        for row in appointments["charts"]["monthly_evolution"]
    )
    busy = max(appointments["charts"]["busy_hours"], key=lambda item: item["value"], default=None)
    lines = [
        "RELATÓRIOS (últimos 90 dias):",
        f"- Atendimentos: {kpis['total']}; comparecimento {kpis['attendance_rate']}%; "
        f"cancelamentos {kpis['cancellation_rate']}%; faltas {kpis['miss_rate']}%",
    ]
    if monthly:
        lines.append(f"- Por mês: {monthly}")
    if busy and busy["value"]:
        lines.append(f"- Faixa de horário mais procurada: {busy['label']} ({busy['value']} sessões)")
    if has_capability(membership, "patients.view"):
        patients = patients_report(user, params, organization=organization)
        risk = patients["kpis"].get("evasion_risk")
        if risk is not None:
            at_risk = ", ".join(tokens.token(row.get("id")) for row in patients["risk"]["results"][:10])
            lines.append(
                f"- Risco de evasão (ativos sem sessão há mais de 30 dias): {risk}"
                + (f" — {at_risk}" if at_risk else "")
            )
    return "\n".join(lines)


def _documentos(user, organization, membership, tokens: PatientTokens) -> str:
    from apps.documents.models import GeneratedDocument
    from apps.documents.selectors.generated_documents import generated_documents_for_user

    since = timezone.now() - timedelta(days=60)
    queryset = generated_documents_for_user(user=user, organization=organization).filter(created_at__gte=since)
    labels = dict(GeneratedDocument.Status.choices)
    counts = Counter(queryset.values_list("status", flat=True))
    by_status = ", ".join(f"{labels.get(key, key).lower()}: {value}" for key, value in counts.most_common()) or "nenhum"
    lines = ["DOCUMENTOS (últimos 60 dias; só tipo e situação, sem conteúdo):", f"- Por situação: {by_status}"]
    pending = queryset.filter(status__in=[GeneratedDocument.Status.DRAFT, GeneratedDocument.Status.FAILED])
    total = pending.count()
    rows = [
        f"- {doc.template_name_snapshot} · {tokens.token(doc.patient_id)} · {labels.get(doc.status, doc.status)} · "
        f"criado {timezone.localtime(doc.created_at):%d/%m}"
        for doc in pending.order_by("-created_at")[:MAX_LINES]
    ]
    if rows:
        lines.append(f"Rascunhos ou com falha, ainda sem PDF: {total}")
        _cap(lines, rows, total - len(rows))
    return "\n".join(lines)


def _comunicacoes(user, organization, membership, tokens: PatientTokens) -> str:
    from apps.communications.models import Communication, CommunicationAutomation
    from apps.communications.selectors.communications import communications_for_user

    now = timezone.now()
    queryset = communications_for_user(user, organization=organization).filter(created_at__gte=now - timedelta(days=30))
    status_labels = dict(Communication.Status.choices)
    channel_labels = dict(Communication.Channel.choices)
    by_status = Counter(queryset.values_list("status", flat=True))
    by_channel = Counter(queryset.values_list("channel", flat=True))
    lines = [
        "COMUNICAÇÕES (últimos 30 dias; sem o texto das mensagens):",
        "- Por situação: "
        + (", ".join(f"{str(status_labels.get(k, k)).lower()}: {v}" for k, v in by_status.most_common()) or "nenhuma"),
        "- Por canal: " + (", ".join(f"{channel_labels.get(k, k)}: {v}" for k, v in by_channel.most_common()) or "nenhum"),
    ]
    scheduled = communications_for_user(user, organization=organization).filter(
        status=Communication.Status.SCHEDULED, scheduled_at__gte=now
    ).count()
    lines.append(f"- Agendadas para os próximos envios: {scheduled}")
    failed = queryset.filter(status=Communication.Status.FAILED).order_by("-created_at")
    rows = [
        f"- falhou · {channel_labels.get(item.channel, item.channel)} · {tokens.token(item.patient_id)} · "
        f"{timezone.localtime(item.created_at):%d/%m}"
        for item in failed[:10]
    ]
    _cap(lines, rows, failed.count() - len(rows))
    automations = CommunicationAutomation.objects.filter(organization=organization)
    active = list(automations.filter(is_active=True).values_list("name", flat=True)[:20])
    lines.append(
        f"- Automações: {len(active)} ativa(s) de {automations.count()}"
        + (f" ({'; '.join(active)})" if active else "")
    )
    return "\n".join(lines)


def _formularios(user, organization, membership, tokens: PatientTokens) -> str:
    from apps.forms.models import FormSubmission
    from apps.forms.selectors.submissions import submissions_for_user

    queryset = submissions_for_user(user=user, organization=organization).select_related("form")
    labels = dict(FormSubmission.Status.choices)
    lines = ["FORMULÁRIOS (sem as respostas):"]
    for status, title in (
        (FormSubmission.Status.DRAFT, "Enviados e ainda não respondidos"),
        (FormSubmission.Status.SUBMITTED, "Respondidos aguardando sua revisão"),
    ):
        items = queryset.filter(status=status)
        total = items.count()
        lines.append(f"- {title}: {total}")
        rows = [
            f"  - {item.form.name} · {tokens.token(item.patient_id)} · {labels.get(item.status, item.status)} · "
            f"{timezone.localtime(item.submitted_at or item.created_at):%d/%m}"
            for item in items.order_by("-created_at")[:15]
        ]
        _cap(lines, rows, total - len(rows))
    return "\n".join(lines)


BUILDERS = {
    "agenda": _agenda,
    "financeiro": _financeiro,
    "pacientes": _pacientes,
    "relatorios": _relatorios,
    "documentos": _documentos,
    "comunicacoes": _comunicacoes,
    "formularios": _formularios,
}


def build_context(*, user, organization, membership, sources, tokens: PatientTokens) -> tuple[str, list[str]]:
    """Texto de contexto e a lista de fontes usadas (só as permitidas)."""

    if organization is None or membership is None:
        return "", []
    allowed = {item["key"] for item in available_sources(membership)}
    used = [key for key in SOURCES if key in set(sources or []) and key in allowed]
    blocks = [BUILDERS[key](user, organization, membership, tokens) for key in used]
    return "\n\n".join(blocks), used


def detokenize(text: str, refs: dict[str, int], names: dict[int, str]) -> str:
    """Troca [Pn] pelo nome do paciente, só para quem pode vê-lo."""

    def replace(match: re.Match) -> str:
        patient_id = refs.get(f"P{match.group(1)}")
        return names.get(patient_id, "[paciente]") if patient_id else match.group(0)

    return TOKEN_PATTERN.sub(replace, text)


def visible_patient_names(*, user, organization, membership, refs: dict[str, int]) -> dict[int, str]:
    if not refs or organization is None or membership is None:
        return {}
    from apps.patients.selectors.patients import patients_accessible_to

    patients = patients_accessible_to(user, organization=organization, membership=membership).filter(
        pk__in=set(refs.values())
    )
    return {patient.pk: patient.display_name for patient in patients}
