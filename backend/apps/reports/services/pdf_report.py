"""Desenho do relatório em PDF com fpdf2 (Python puro).

O relatório não passa pelo WeasyPrint (``apps.core.pdf_engine``): aquele motor
depende de Pango/GObject, ausentes no Windows de desenvolvimento, e o fallback
de lá descarta o CSS. Aqui o layout é desenhado direto, então o arquivo que se
confere em desenvolvimento é o mesmo que sai em produção.

Gráficos são retângulos e linhas vetoriais (o equivalente a um SVG estático),
sem imagem nem JavaScript. A fonte é a Helvetica embutida no leitor de PDF, que
cobre o Latin-1 (todos os acentos do português).
"""

from __future__ import annotations

from typing import cast

from apps.core.pdf_engine import PdfRendererUnavailable
from apps.reports.services.export_document import (
    CENTER,
    RIGHT,
    BarChart,
    Kpi,
    ReportDocument,
    Table,
)
from apps.reports.services.export_format import format_currency, format_datetime, format_integer

try:  # fpdf2 é Python puro; a ausência só acontece em ambiente mal instalado.
    from fpdf import FPDF
    from fpdf.enums import TableBordersLayout, TableCellFillMode
    from fpdf.fonts import FontFace
except ImportError:  # pragma: no cover - coberto pelo teste de indisponibilidade
    FPDF = object  # type: ignore[misc,assignment]
    FPDF_AVAILABLE = False
else:
    FPDF_AVAILABLE = True

INK = (31, 36, 45)
MUTED = (104, 110, 122)
FAINT = (150, 155, 164)
LINE = (228, 223, 216)
SURFACE = (249, 247, 244)
HEAD_FILL = (243, 236, 229)
BRAND = (201, 106, 50)
BRAND_DARK = (146, 74, 33)
BRAND_TINT = (251, 240, 231)
TONES = {
    "brand": BRAND,
    "muted": (178, 184, 192),
    "dark": (96, 70, 56),
    "soft": (227, 165, 120),
}

PAGE_MARGIN = 14.0
TOP_RUNNING = 24.0
BOTTOM_MARGIN = 20.0
GAP = 4.0

_REPLACEMENTS = {
    "—": "-",
    "–": "-",
    "‘": "'",
    "’": "'",
    "“": '"',
    "”": '"',
    "•": "·",
    "…": "...",
    " ": " ",  # espaço não separável
    " ": " ",  # espaço fino não separável
}


def _safe(text: object) -> str:
    """Restringe ao Latin-1 da Helvetica embutida; o resto vira ``?``."""

    value = "" if text is None else str(text)
    for source, target in _REPLACEMENTS.items():
        value = value.replace(source, target)
    return value.encode("latin-1", "replace").decode("latin-1")


def _initials(name: str) -> str:
    words = [word for word in name.replace("-", " ").split() if word[:1].isalnum()]
    skip = {"de", "da", "do", "das", "dos", "e"}
    letters = [word[0] for word in words if word.lower() not in skip]
    return ("".join(letters[:2]) or "E").upper()


def _format_value(value: float, value_format: str) -> str:
    return format_currency(value) if value_format == "currency" else format_integer(value)


class _ReportPDF(FPDF):
    def __init__(self, document: ReportDocument):
        super().__init__(orientation="P", unit="mm", format="A4")
        self.document = document
        self.set_margins(PAGE_MARGIN, PAGE_MARGIN, PAGE_MARGIN)
        self.set_auto_page_break(auto=True, margin=BOTTOM_MARGIN)
        self.set_title(document.title)
        self.set_author(document.branding.name)
        self.set_creator("Elo Terapêutico")
        self.set_lang("pt-BR")
        self.alias_nb_pages()

    # ── estrutura da página ─────────────────────────────────────────────
    @property
    def content_width(self) -> float:
        return self.w - self.l_margin - self.r_margin

    def text_style(self, size: float, color=INK, style: str = "") -> None:
        self.set_font("Helvetica", style=style, size=size)
        self.set_text_color(*color)

    def fit(self, text: str, width: float) -> str:
        text = _safe(text)
        if self.get_string_width(text) <= width:
            return text
        while text and self.get_string_width(text + "...") > width:
            text = text[:-1]
        return text.rstrip() + "..."

    def header(self) -> None:
        if self.page_no() == 1:
            return
        top = 10.0
        self.text_style(7.5, MUTED, "B")
        self.set_xy(self.l_margin, top)
        self.cell(self.content_width / 2, 5, self.fit(self.document.branding.name, 90))
        self.text_style(7.5, MUTED)
        self.set_xy(self.l_margin + self.content_width / 2, top)
        label = f"{self.document.title} · {self.document.period_label}"
        self.cell(self.content_width / 2, 5, self.fit(label, 90), align="R")
        self.set_draw_color(*LINE)
        self.set_line_width(0.25)
        self.line(self.l_margin, top + 7, self.w - self.r_margin, top + 7)
        self.set_y(TOP_RUNNING)

    def footer(self) -> None:
        y = self.h - 13
        self.set_draw_color(*LINE)
        self.set_line_width(0.25)
        self.line(self.l_margin, y, self.w - self.r_margin, y)
        self.set_xy(self.l_margin, y + 1.8)
        self.text_style(6.8, MUTED)
        self.multi_cell(
            self.content_width - 32,
            3.2,
            _safe(
                "Documento confidencial. Contém dados pessoais e de saúde protegidos pela "
                "LGPD (Lei nº 13.709/2018). Uso restrito ao consultório; não compartilhe "
                "sem base legal. Gerado pelo Elo Terapêutico."
            ),
        )
        self.set_xy(self.w - self.r_margin - 32, y + 1.8)
        self.text_style(7.5, INK, "B")
        self.cell(32, 3.6, f"Página {self.page_no()} de {{nb}}", align="R")

    def line_count(self, width: float, height: float, text: str) -> int:
        lines = self.multi_cell(width, height, _safe(text), dry_run=True, output="LINES")
        return len(cast(list[str], lines))

    def ensure_space(self, height: float) -> None:
        if self.get_y() + height > self.h - BOTTOM_MARGIN:
            self.add_page()

    # ── blocos ──────────────────────────────────────────────────────────
    def cover(self) -> None:
        document = self.document
        branding = document.branding
        top = PAGE_MARGIN
        size = 12.0
        self.set_fill_color(*BRAND_TINT)
        self.rect(self.l_margin, top, size, size, style="F", round_corners=True, corner_radius=2.4)
        self.text_style(10, BRAND_DARK, "B")
        self.set_xy(self.l_margin, top)
        self.cell(size, size, _safe(_initials(branding.name)), align="C")

        text_x = self.l_margin + size + 4
        right_width = 52.0
        name_width = self.content_width - size - 4 - right_width - 4
        self.set_xy(text_x, top + 0.6)
        self.text_style(12, INK, "B")
        self.cell(name_width, 6, self.fit(branding.name, name_width))
        issuer = f"Emitido por {branding.issuer}"
        if branding.details:
            issuer += f" · {branding.details}"
        self.set_xy(text_x, top + 6.6)
        self.text_style(8.2, MUTED)
        self.cell(name_width, 4.5, self.fit(issuer, name_width))

        self.set_xy(self.w - self.r_margin - right_width, top + 0.8)
        self.text_style(7.2, MUTED)
        self.cell(right_width, 4, "Emitido em", align="R")
        self.set_xy(self.w - self.r_margin - right_width, top + 5.2)
        self.text_style(8.6, INK, "B")
        self.cell(right_width, 4.5, _safe(format_datetime(document.generated_at)), align="R")

        rule_y = top + size + 5
        self.set_draw_color(*LINE)
        self.set_line_width(0.3)
        self.line(self.l_margin, rule_y, self.w - self.r_margin, rule_y)
        self.set_draw_color(*BRAND)
        self.set_line_width(0.8)
        self.line(self.l_margin, rule_y, self.l_margin + 18, rule_y)

        self.set_xy(self.l_margin, rule_y + 7)
        self.text_style(19, INK, "B")
        self.cell(self.content_width, 9, _safe(document.title))
        self.set_xy(self.l_margin, rule_y + 17)
        self.text_style(9.2, MUTED)
        self.cell(self.get_string_width("Período: ") + 0.4, 5, "Período: ")
        self.text_style(9.2, INK, "B")
        self.cell(0, 5, _safe(document.period_label))
        self.set_y(rule_y + 27)

    def notice(self, text: str) -> None:
        self.text_style(8.8, BRAND_DARK)
        height = self.line_count(self.content_width - 10, 4.6, text) * 4.6 + 7
        self.ensure_space(height + GAP)
        y = self.get_y()
        self.set_fill_color(*BRAND_TINT)
        self.rect(self.l_margin, y, self.content_width, height, style="F", round_corners=True, corner_radius=2)
        self.set_xy(self.l_margin + 5, y + 3.5)
        self.multi_cell(self.content_width - 10, 4.6, _safe(text))
        self.set_y(y + height + GAP + 2)

    def kpi_row(self, kpis: list[Kpi]) -> None:
        if not kpis:
            return
        height = 23.0
        self.ensure_space(height + 8)
        count = len(kpis)
        width = (self.content_width - GAP * (count - 1)) / count
        y = self.get_y()
        for index, kpi in enumerate(kpis):
            x = self.l_margin + index * (width + GAP)
            self.set_fill_color(*SURFACE)
            self.set_draw_color(*LINE)
            self.set_line_width(0.2)
            self.rect(x, y, width, height, style="DF", round_corners=True, corner_radius=2.2)
            inner = width - 8
            self.set_xy(x + 4, y + 3.4)
            self.text_style(7.4, MUTED)
            self.cell(inner, 3.8, self.fit(kpi.label, inner))
            size = 15.0
            self.set_font("Helvetica", "B", size)
            while size > 9 and self.get_string_width(_safe(kpi.value)) > inner:
                size -= 0.5
                self.set_font("Helvetica", "B", size)
            self.set_text_color(*INK)
            self.set_xy(x + 4, y + 8.4)
            self.cell(inner, 7, _safe(kpi.value))
            if kpi.hint:
                self.set_xy(x + 4, y + 16.4)
                self.text_style(6.8, FAINT)
                self.cell(inner, 3.6, self.fit(kpi.hint, inner))
        self.set_y(y + height + 9)

    def section_title(self, title: str, reserve: float) -> None:
        self.ensure_space(reserve + 9)
        self.text_style(10.5, INK, "B")
        self.set_x(self.l_margin)
        self.cell(self.content_width, 6, _safe(title))
        self.ln(7.5)

    # ── gráficos ────────────────────────────────────────────────────────
    @staticmethod
    def chart_is_wide(chart: BarChart) -> bool:
        return len(chart.series) > 1 or (not chart.horizontal and len(chart.categories) > 9)

    @staticmethod
    def chart_totals(chart: BarChart) -> list[float]:
        return [
            sum(series.values[index] for series in chart.series if index < len(series.values))
            for index in range(len(chart.categories))
        ]

    def chart_height(self, chart: BarChart, width: float) -> float:
        header = 9.0
        caption = 0.0
        if chart.caption:
            self.text_style(6.8, MUTED)
            caption = self.line_count(width, 3.4, chart.caption) * 3.4 + 2
        if max(self.chart_totals(chart), default=0) <= 0:
            return header + 14.0 + caption
        if chart.horizontal:
            return header + max(len(chart.categories), 1) * 7.0 + 2 + caption
        return header + 50.0 + caption

    def charts(self, charts: list[BarChart]) -> None:
        if not charts:
            return
        self.section_title("Visão geral", 0)
        row: list[BarChart] = []
        rows: list[list[BarChart]] = []
        for chart in charts:
            if self.chart_is_wide(chart):
                if row:
                    rows.append(row)
                    row = []
                rows.append([chart])
                continue
            row.append(chart)
            if len(row) == 2:
                rows.append(row)
                row = []
        if row:
            rows.append(row)

        for group in rows:
            # Gráfico sem par ocupa a largura toda em vez de deixar meia linha vazia.
            width = self.content_width if len(group) == 1 else (self.content_width - GAP * 2) / 2
            height = max(self.chart_height(chart, width - 8) for chart in group)
            self.ensure_space(height + 8)
            y = self.get_y()
            for index, chart in enumerate(group):
                x = self.l_margin + index * (width + GAP * 2)
                self.set_draw_color(*LINE)
                self.set_line_width(0.2)
                self.rect(x, y, width, height + 6, style="D", round_corners=True, corner_radius=2.2)
                self.draw_chart(chart, x + 4, y + 4, width - 8, height)
            self.set_y(y + height + 6 + GAP + 2)
        self.ln(3)

    def draw_chart(self, chart: BarChart, x: float, y: float, width: float, height: float) -> None:
        self.set_xy(x, y)
        self.text_style(8.6, INK, "B")
        title_width = width * 0.6 if len(chart.series) > 1 else width
        self.cell(title_width, 4.5, self.fit(chart.title, title_width))
        if len(chart.series) > 1:
            self.legend(chart, x, y, width)
        top = y + 9
        caption_height = 0.0
        if chart.caption:
            self.text_style(6.8, MUTED)
            caption_height = self.line_count(width, 3.4, chart.caption) * 3.4 + 2
        body = height - 9 - caption_height
        totals = self.chart_totals(chart)
        if not chart.categories or max(totals, default=0) <= 0:
            self.set_xy(x, top + body / 2 - 3)
            self.text_style(8, FAINT)
            self.cell(width, 5, "Sem dados no período", align="C")
        elif chart.horizontal:
            self.horizontal_bars(chart, x, top, width, totals)
        else:
            self.vertical_bars(chart, x, top, width, body, totals)
        if chart.caption:
            self.set_xy(x, y + height - caption_height + 1.5)
            self.text_style(6.8, MUTED)
            self.multi_cell(width, 3.4, _safe(chart.caption))

    def legend(self, chart: BarChart, x: float, y: float, width: float) -> None:
        self.text_style(6.8, MUTED)
        cursor = x + width
        for series in reversed(chart.series):
            label = _safe(series.label)
            label_width = self.get_string_width(label)
            cursor -= label_width
            self.set_xy(cursor, y + 0.6)
            self.cell(label_width, 3.4, label)
            cursor -= 3.6
            self.set_fill_color(*TONES.get(series.tone, BRAND))
            self.rect(cursor, y + 1.2, 2.4, 2.4, style="F", round_corners=True, corner_radius=0.6)
            cursor -= 4.0

    def vertical_bars(
        self,
        chart: BarChart,
        x: float,
        top: float,
        width: float,
        body: float,
        totals: list[float],
    ) -> None:
        label_band = 6.0
        value_band = 5.0
        baseline = top + body - label_band
        plot_height = body - label_band - value_band
        peak = max(totals)
        self.set_draw_color(*LINE)
        self.set_line_width(0.15)
        for step in (1, 2, 3):
            grid_y = baseline - plot_height * step / 3
            self.set_dash_pattern(dash=0.6, gap=0.9)
            self.line(x, grid_y, x + width, grid_y)
        self.set_dash_pattern()
        self.set_line_width(0.3)
        self.line(x, baseline, x + width, baseline)

        count = len(chart.categories)
        slot = width / count
        bar = min(slot * 0.56, 16.0)
        for index, category in enumerate(chart.categories):
            center = x + slot * index + slot / 2
            stacked = baseline
            for series in chart.series:
                value = series.values[index] if index < len(series.values) else 0
                if value <= 0:
                    continue
                bar_height = plot_height * value / peak
                self.set_fill_color(*TONES.get(series.tone, BRAND))
                self.rect(center - bar / 2, stacked - bar_height, bar, bar_height, style="F")
                stacked -= bar_height
            total = totals[index]
            if total > 0:
                self.text_style(6.6, INK, "B")
                label = self.fit(_format_value(total, chart.value_format), slot)
                self.set_xy(center - slot / 2, stacked - 4.2)
                self.cell(slot, 3.6, label, align="C")
            self.text_style(6.4, MUTED)
            self.set_xy(center - slot / 2, baseline + 1.4)
            self.cell(slot, 3.6, self.fit(category, slot - 0.6), align="C")

    def horizontal_bars(
        self,
        chart: BarChart,
        x: float,
        top: float,
        width: float,
        totals: list[float],
    ) -> None:
        label_width = min(width * 0.34, 38.0)
        value_width = 24.0 if chart.value_format == "currency" else 14.0
        track = width - label_width - value_width - 2
        peak = max(totals)
        row_height = 7.0
        values = chart.series[0].values
        tone = TONES.get(chart.series[0].tone, BRAND)
        for index, category in enumerate(chart.categories):
            row_y = top + index * row_height
            self.text_style(7.2, INK)
            self.set_xy(x, row_y + 0.6)
            self.cell(label_width - 2, 4, self.fit(category, label_width - 3))
            self.set_fill_color(*SURFACE)
            self.rect(x + label_width, row_y + 1.1, track, 3.2, style="F", round_corners=True, corner_radius=1.2)
            value = values[index] if index < len(values) else 0
            if value > 0:
                self.set_fill_color(*tone)
                bar_width = max(track * value / peak, 1.6)
                self.rect(
                    x + label_width, row_y + 1.1, bar_width, 3.2, style="F", round_corners=True, corner_radius=1.2
                )
            self.text_style(7.2, INK, "B")
            self.set_xy(x + width - value_width, row_y + 0.6)
            self.cell(value_width, 4, _safe(_format_value(value, chart.value_format)), align="R")

    # ── tabelas ─────────────────────────────────────────────────────────
    def draw_table(self, table: Table) -> None:
        self.section_title(table.title, 38)
        total_weight = sum(column.weight for column in table.columns)
        widths = [self.content_width * column.weight / total_weight for column in table.columns]
        aligns = [column.align for column in table.columns]
        self.text_style(7.4, INK)
        self.set_draw_color(*LINE)
        self.set_line_width(0.2)
        # O fpdf2 parte da cor de preenchimento corrente; sem isto a zebra herda
        # a cor da última barra desenhada.
        self.set_fill_color(*SURFACE)
        headings = FontFace(emphasis="B", color=INK, fill_color=HEAD_FILL, size_pt=7.2)
        strong = FontFace(emphasis="B", color=INK)
        with self.table(
            col_widths=widths,
            width=self.content_width,
            text_align=tuple(aligns),
            headings_style=headings,
            borders_layout=TableBordersLayout.HORIZONTAL_LINES,
            cell_fill_color=SURFACE,
            cell_fill_mode=TableCellFillMode.EVEN_ROWS,
            line_height=3.5,
            padding=(1.7, 1.4),
            v_align="MIDDLE",
            repeat_headings=1,
        ) as grid:
            heading = grid.row()
            for column in table.columns:
                heading.cell(_safe(column.label), align=column.align)
            if not table.rows:
                row = grid.row()
                row.cell(_safe(table.empty_message), colspan=len(table.columns), align=CENTER)
            for index, values in enumerate(table.rows):
                row = grid.row()
                style = strong if index in table.strong_rows else None
                for column, value in zip(table.columns, values, strict=False):
                    row.cell(_safe(value), align=column.align, style=style)
        if table.note:
            self.ln(1.5)
            self.text_style(6.8, MUTED, "I")
            self.multi_cell(self.content_width, 3.4, _safe(table.note))
        self.ln(7)

    # ── montagem ────────────────────────────────────────────────────────
    def render(self) -> bytes:
        self.add_page()
        self.cover()
        if self.document.notice:
            self.notice(self.document.notice)
        self.kpi_row(self.document.kpis)
        self.charts(self.document.charts)
        for table in self.document.tables:
            self.draw_table(table)
        return bytes(self.output())


def render_report_pdf(document: ReportDocument) -> bytes:
    if not FPDF_AVAILABLE:
        raise PdfRendererUnavailable("O pacote fpdf2 não está instalado.")
    return _ReportPDF(document).render()


__all__ = ["render_report_pdf"]
