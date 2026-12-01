"""Conteúdo impresso de cada relatório, separado do desenho do PDF.

``build_export_document`` transforma o payload de um builder (o mesmo que a tela
usa) em um documento neutro: indicadores, gráficos e tabelas já formatados em
português. O renderizador só desenha; não sabe nada de consultas nem de regras.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from apps.reports.services.export_format import (
    format_currency,
    format_date,
    format_integer,
    format_percent,
    format_time,
)

LEFT = "LEFT"
RIGHT = "RIGHT"
CENTER = "CENTER"


@dataclass(frozen=True)
class Branding:
    """Quem emite o relatório: consultório e profissional logado."""

    name: str
    issuer: str
    details: str = ""


@dataclass(frozen=True)
class Kpi:
    label: str
    value: str
    hint: str = ""


@dataclass(frozen=True)
class Series:
    label: str
    values: list[float]
    tone: str = "brand"  # brand | muted | dark | soft


@dataclass(frozen=True)
class BarChart:
    title: str
    categories: list[str]
    series: list[Series]
    value_format: str = "integer"  # integer | currency
    horizontal: bool = False
    caption: str = ""


@dataclass(frozen=True)
class Column:
    label: str
    weight: float
    align: str = LEFT


@dataclass(frozen=True)
class Table:
    title: str
    columns: list[Column]
    rows: list[list[str]]
    empty_message: str = "Nenhum registro no período."
    note: str = ""
    strong_rows: tuple[int, ...] = ()


@dataclass
class ReportDocument:
    title: str
    period_label: str
    branding: Branding
    generated_at: datetime
    subtitle: str = ""
    notice: str = ""
    kpis: list[Kpi] = field(default_factory=list)
    charts: list[BarChart] = field(default_factory=list)
    tables: list[Table] = field(default_factory=list)


REPORT_TITLES = {
    "appointments": "Relatório de atendimentos",
    "patients": "Relatório de pacientes",
    "financial": "Relatório financeiro",
    "online-scheduling": "Relatório de agendamento online",
}


def report_branding(user, organization) -> Branding:
    """Nome para o cabeçalho: o configurado para documentos, senão o do consultório."""

    settings = getattr(organization, "settings", None) if organization else None
    name = (
        (getattr(settings, "business_name_on_documents", "") or "").strip()
        or (getattr(organization, "name", "") or "").strip()
        or (getattr(user, "clinic_name", "") or "").strip()
        or (getattr(user, "full_name", "") or "").strip()
        or "Consultório"
    )
    issuer = (getattr(user, "full_name", "") or "").strip() or user.get_username()
    crp = (getattr(user, "crp_number", "") or "").strip()
    details = f"CRP {crp}" if crp else ""
    return Branding(name=name, issuer=issuer, details=details)


def _period_label(payload: dict[str, Any]) -> str:
    period = payload.get("period") or {}
    start = format_date(period.get("start_date"), empty="")
    end = format_date(period.get("end_date"), empty="")
    if start and end:
        return start if start == end else f"{start} a {end}"
    return "Período não informado"


def _truncation_note(shown: int, total: int) -> str:
    if total <= shown:
        return ""
    return (
        f"Mostrando os {format_integer(shown)} registros mais recentes de "
        f"{format_integer(total)}. Para a lista completa, exporte em CSV."
    )


def _labels_values(items: list[dict[str, Any]]) -> tuple[list[str], list[float]]:
    return (
        [str(item.get("label", "")) for item in items],
        [float(item.get("value") or 0) for item in items],
    )


def _appointments(document: ReportDocument, payload: dict[str, Any]) -> None:
    kpis = payload.get("kpis", {})
    charts = payload.get("charts", {})
    table = payload.get("table", {})
    statuses = charts.get("status_distribution", [])
    completed = next((item["value"] for item in statuses if item.get("key") == "completed"), 0)
    document.kpis = [
        Kpi("Sessões no período", format_integer(kpis.get("total")), "todas as situações"),
        Kpi(
            "Comparecimento",
            format_percent(kpis.get("attendance_rate")),
            f"{format_integer(completed)} " + ("realizada" if completed == 1 else "realizadas"),
        ),
        Kpi(
            "Cancelamentos",
            format_percent(kpis.get("cancellation_rate")),
            "das sessões do período",
        ),
        Kpi("Faltas", format_percent(kpis.get("miss_rate")), "das sessões do período"),
    ]

    visible_statuses = [item for item in statuses if item.get("value")] or statuses
    labels, values = _labels_values(visible_statuses)
    document.charts.append(BarChart("Sessões por situação", labels, [Series("Sessões", values)], horizontal=True))
    labels, values = _labels_values(charts.get("busy_hours", []))
    document.charts.append(BarChart("Horários com mais sessões", labels, [Series("Sessões", values)]))
    monthly = charts.get("monthly_evolution", [])
    if len(monthly) > 1:
        document.charts.append(
            BarChart(
                "Evolução mensal",
                [item["label"] for item in monthly],
                [
                    Series("Realizadas", [item["completed"] for item in monthly], "brand"),
                    Series("Canceladas", [item["cancelled"] for item in monthly], "muted"),
                    Series("Faltas", [item["missed"] for item in monthly], "dark"),
                ],
            )
        )
    insurance = charts.get("by_insurance", [])
    if len(insurance) > 1:
        labels, values = _labels_values(insurance)
        document.charts.append(BarChart("Sessões por convênio", labels, [Series("Sessões", values)], horizontal=True))

    results = table.get("results", [])
    document.tables.append(
        Table(
            title="Sessões",
            columns=[
                Column("Data", 18),
                Column("Hora", 10),
                Column("Paciente", 33),
                Column("Profissional", 27),
                Column("Situação", 17),
                Column("Sala", 21),
                Column("Convênio", 20),
                Column("Valor", 20, RIGHT),
            ],
            rows=[
                [
                    format_date(row.get("date")),
                    format_time(row.get("start_time")),
                    row.get("patient") or "-",
                    row.get("professional") or "-",
                    row.get("status_display") or "-",
                    row.get("room") or "-",
                    row.get("insurance") or "-",
                    format_currency(row.get("amount")),
                ]
                for row in results
            ],
            note=_truncation_note(len(results), table.get("count", len(results))),
        )
    )


def _patients(document: ReportDocument, payload: dict[str, Any], risk_days: int) -> None:
    kpis = payload.get("kpis", {})
    charts = payload.get("charts", {})
    risk = payload.get("risk", {})
    document.kpis = [
        Kpi("Pacientes ativos", format_integer(kpis.get("active_patients")), "em acompanhamento"),
        Kpi("Novos no período", format_integer(kpis.get("new_patients")), "cadastros"),
        Kpi(
            "Risco de evasão",
            format_integer(kpis.get("evasion_risk")),
            f"sem sessão há mais de {risk_days} dias",
        ),
        Kpi("Retenção", format_percent(kpis.get("retention_rate")), "ativos com sessão no período"),
    ]
    monthly = charts.get("new_patients_by_month", [])
    labels, values = _labels_values(monthly)
    document.charts.append(BarChart("Novos pacientes por mês", labels, [Series("Pacientes", values)]))
    labels, values = _labels_values(charts.get("age_distribution", []))
    labels = ["S/ data" if label == "Sem data" else label for label in labels]
    document.charts.append(BarChart("Faixa etária (anos)", labels, [Series("Pacientes", values)]))
    labels, values = _labels_values(charts.get("active_vs_inactive", []))
    document.charts.append(BarChart("Ativos e inativos", labels, [Series("Pacientes", values)], horizontal=True))
    professionals = charts.get("patients_by_professional", [])
    if len(professionals) > 1:
        labels, values = _labels_values(professionals)
        document.charts.append(
            BarChart(
                "Pacientes por profissional",
                labels,
                [Series("Pacientes", values)],
                horizontal=True,
            )
        )

    results = risk.get("results", [])
    document.tables.append(
        Table(
            title=f"Pacientes sem sessão realizada há mais de {risk_days} dias",
            columns=[
                Column("Paciente", 34),
                Column("Profissional", 28),
                Column("Última sessão", 18),
                Column("Próxima sessão", 18),
                Column("Dias sem sessão", 15, RIGHT),
                Column("Situação", 18),
                Column("Contato", 32),
            ],
            rows=[
                [
                    row.get("patient") or "-",
                    row.get("professional") or "-",
                    format_date(row.get("last_appointment"), empty="Nenhuma"),
                    format_date(row.get("next_appointment"), empty="Não agendada"),
                    format_integer(row.get("days_without_appointment")),
                    row.get("status_display") or "-",
                    row.get("contact") or "-",
                ]
                for row in results
            ],
            empty_message="Nenhum paciente em risco de evasão com esse critério.",
            note=_truncation_note(len(results), risk.get("count", len(results))),
        )
    )


def _financial(document: ReportDocument, payload: dict[str, Any]) -> None:
    kpis = payload.get("kpis", {})
    dre = payload.get("dre", {})
    projection = payload.get("projection", {})
    transactions = payload.get("transactions", {})
    overdue_titles = int(kpis.get("overdue_titles") or 0)
    document.kpis = [
        Kpi("Receita líquida", format_currency(dre.get("net_revenue")), "receitas menos estornos"),
        Kpi("Despesas", format_currency(dre.get("expenses")), "lançadas no período"),
        Kpi(
            "Resultado operacional",
            format_currency(dre.get("operational_result")),
            "receita líquida menos despesas",
        ),
        Kpi(
            "Em atraso",
            format_currency(kpis.get("overdue_value")),
            f"{format_integer(overdue_titles)} " + ("título vencido" if overdue_titles == 1 else "títulos vencidos"),
        ),
    ]

    labels, values = _labels_values(payload.get("revenue_by_insurance", []))
    document.charts.append(
        BarChart(
            "Receita por convênio",
            labels,
            [Series("Receita", values)],
            value_format="currency",
            horizontal=True,
        )
    )
    series = projection.get("series", [])
    labels, values = _labels_values(series)
    document.charts.append(
        BarChart(
            "Receita prevista (próximos 3 meses)",
            labels,
            [Series("Previsto", values, "soft")],
            value_format="currency",
            caption=(
                "Mensalidades ativas mais o saldo de pacotes dividido em três meses. "
                f"Total previsto: {format_currency(projection.get('projected_total_3m'))}."
            ),
        )
    )

    document.tables.append(
        Table(
            title="Demonstrativo de resultado",
            columns=[Column("Linha", 70), Column("Valor", 30, RIGHT)],
            rows=[
                ["Receita bruta", format_currency(dre.get("gross_revenue"))],
                ["(-) Cancelamentos e estornos", format_currency(dre.get("cancellations"))],
                ["Receita líquida", format_currency(dre.get("net_revenue"))],
                ["(-) Despesas", format_currency(dre.get("expenses"))],
                ["Resultado operacional", format_currency(dre.get("operational_result"))],
            ],
            strong_rows=(2, 4),
        )
    )
    delinquency = payload.get("delinquency_by_patient", [])
    if delinquency:
        document.tables.append(
            Table(
                title="Valores em atraso por paciente",
                columns=[
                    Column("Paciente", 50),
                    Column("Títulos", 14, RIGHT),
                    Column("Dias em atraso", 18, RIGHT),
                    Column("Valor em aberto", 22, RIGHT),
                ],
                rows=[
                    [
                        row.get("patient") or "-",
                        format_integer(row.get("titles")),
                        format_integer(row.get("days_overdue")),
                        format_currency(row.get("value")),
                    ]
                    for row in delinquency
                ],
            )
        )
    results = transactions.get("results", [])
    document.tables.append(
        Table(
            title="Lançamentos do período",
            columns=[
                Column("Data", 18),
                Column("Descrição", 30),
                Column("Paciente", 27),
                Column("Categoria", 17),
                Column("Tipo", 14),
                Column("Valor", 20, RIGHT),
                Column("Situação", 18),
                Column("Vence em", 18),
                Column("Pago em", 18),
            ],
            rows=[
                [
                    format_date(row.get("date")),
                    row.get("description") or "-",
                    row.get("patient") or "-",
                    row.get("category_display") or "-",
                    row.get("type_display") or "-",
                    format_currency(row.get("amount")),
                    row.get("status_display") or "-",
                    format_date(row.get("due_date")),
                    format_date(row.get("paid_at")),
                ]
                for row in results
            ],
            note=_truncation_note(len(results), transactions.get("count", len(results))),
        )
    )


def _online_scheduling(document: ReportDocument, payload: dict[str, Any]) -> None:
    kpis = payload.get("kpis", {})
    statuses = payload.get("statuses", {})
    if not payload.get("enabled"):
        document.notice = (
            "O agendamento online ainda não está ativo neste consultório. "
            "Os indicadores abaixo passam a ser preenchidos quando o recurso for ligado."
        )
    document.kpis = [
        Kpi("Visitas à página", format_integer(kpis.get("views")), "acessos totais"),
        Kpi("Solicitações", format_integer(kpis.get("requests")), "pedidos de horário"),
        Kpi("Conversão", format_percent(kpis.get("conversion_rate")), "visitas que viraram pedido"),
        Kpi(
            "Aguardando resposta",
            format_integer(kpis.get("pending_requests")),
            "pedidos pendentes",
        ),
    ]
    labels = {"approved": "Aprovadas", "pending": "Pendentes", "rejected": "Recusadas"}
    document.tables.append(
        Table(
            title="Solicitações por situação",
            columns=[Column("Situação", 60), Column("Quantidade", 20, RIGHT), Column("Parcela", 20, RIGHT)],
            rows=[
                [
                    label,
                    format_integer(statuses.get(key, {}).get("count")),
                    format_percent(statuses.get(key, {}).get("percentage")),
                ]
                for key, label in labels.items()
            ],
        )
    )


def build_export_document(
    report_type: str,
    payload: dict[str, Any],
    *,
    branding: Branding,
    generated_at: datetime,
    risk_days: int = 30,
) -> ReportDocument:
    document = ReportDocument(
        title=REPORT_TITLES.get(report_type, "Relatório"),
        period_label=_period_label(payload),
        branding=branding,
        generated_at=generated_at,
    )
    if report_type == "appointments":
        _appointments(document, payload)
    elif report_type == "patients":
        _patients(document, payload, risk_days)
    elif report_type == "financial":
        _financial(document, payload)
    else:
        _online_scheduling(document, payload)
    return document


__all__ = [
    "BarChart",
    "Branding",
    "Column",
    "Kpi",
    "REPORT_TITLES",
    "ReportDocument",
    "Series",
    "Table",
    "build_export_document",
    "report_branding",
]
