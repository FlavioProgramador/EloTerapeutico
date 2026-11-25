"""Exportação CSV e PDF dos relatórios disponíveis."""

import csv
import html
from io import StringIO
from typing import Any

from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.negotiation import DefaultContentNegotiation
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.pdf_engine import HTML, PdfRendererUnavailable
from apps.organizations.services.tenant_context import ensure_request_organization
from apps.reports.permissions import CanExportReports
from apps.reports.services import (
    appointments_report,
    financial_report,
    online_scheduling_report,
    patients_report,
)
from apps.reports.views.reports import INVALID_PERIOD_RESPONSE

REPORT_BUILDERS = {
    "appointments": appointments_report,
    "patients": patients_report,
    "financial": financial_report,
    "online-scheduling": online_scheduling_report,
}
REPORT_TITLES = {
    "appointments": "Relatório de atendimentos",
    "patients": "Relatório de pacientes",
    "financial": "Relatório financeiro",
    "online-scheduling": "Relatório de agendamento online",
}
PDF_UNAVAILABLE_RESPONSE = {
    "detail": "Exportacao em PDF temporariamente indisponivel. Use CSV neste momento."
}


def _private_headers(response: HttpResponse, filename: str) -> HttpResponse:
    response["Content-Disposition"] = f'attachment; filename="{filename}"'
    response["Cache-Control"] = "private, no-store, max-age=0"
    response["X-Content-Type-Options"] = "nosniff"
    return response


class _IgnoreFormatQueryNegotiation(DefaultContentNegotiation):
    """Aqui ``?format=csv|pdf`` é o formato do arquivo, não o renderizador do DRF.

    Sem isso o DRF procura um renderizador "csv" ou "pdf", não acha e responde 404
    antes de a view rodar. As respostas de erro continuam em JSON.
    """

    def select_renderer(self, request, renderers, format_suffix=None):
        renderer = renderers[0]
        return renderer, renderer.media_type


class ReportExportView(APIView):
    permission_classes = [IsAuthenticated, CanExportReports]
    content_negotiation_class = _IgnoreFormatQueryNegotiation

    def get(self, request):
        organization, _ = ensure_request_organization(
            request=request,
            required=True,
        )
        report_type = request.query_params.get("type") or "appointments"
        export_format = request.query_params.get("format") or "csv"
        builder = REPORT_BUILDERS.get(report_type)
        if not builder:
            return Response(
                {"detail": "Tipo de relatorio invalido."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if export_format not in {"csv", "pdf"}:
            return Response(
                {"detail": "Formato de exportacao invalido."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            payload = builder(
                request.user,
                request.query_params,
                organization=organization,
            )
        except ValueError:
            return Response(
                INVALID_PERIOD_RESPONSE,
                status=status.HTTP_400_BAD_REQUEST,
            )

        header, rows = self._table(report_type, payload)
        if export_format == "pdf":
            return self._pdf_response(report_type, header, rows, request.query_params)
        return self._csv_response(report_type, header, rows)

    @staticmethod
    def _table(report_type: str, payload: dict[str, Any]) -> tuple[list[str], list[list]]:
        """Cabeçalho e linhas do relatório, os mesmos no CSV e no PDF."""

        if report_type == "appointments":
            header = [
                "Data",
                "Horario",
                "Paciente",
                "Profissional",
                "Status",
                "Sala",
                "Convenio",
                "Valor",
            ]
            rows = [
                [
                    row["date"],
                    row["start_time"],
                    row["patient"],
                    row["professional"],
                    row["status_display"],
                    row["room"],
                    row["insurance"],
                    row["amount"],
                ]
                for row in payload.get("table", {}).get("results", [])
            ]
        elif report_type == "patients":
            header = [
                "Paciente",
                "Profissional",
                "Ultimo atendimento",
                "Proximo agendamento",
                "Dias sem consulta",
                "Status",
                "Contato",
            ]
            rows = [
                [
                    row["patient"],
                    row["professional"],
                    row["last_appointment"] or "",
                    row["next_appointment"] or "",
                    row["days_without_appointment"],
                    row["status_display"],
                    row["contact"] or "",
                ]
                for row in payload.get("risk", {}).get("results", [])
            ]
        elif report_type == "financial":
            header = [
                "Data",
                "Tipo",
                "Descricao",
                "Paciente",
                "Categoria",
                "Convenio",
                "Valor",
                "Status",
                "Vencimento",
                "Pagamento",
            ]
            rows = [
                [
                    row["date"],
                    row["type_display"],
                    row["description"],
                    row["patient"],
                    row["category_display"],
                    row["insurance"],
                    row["amount"],
                    row["status_display"],
                    row["due_date"] or "",
                    row["paid_at"] or "",
                ]
                for row in payload.get("transactions", {}).get("results", [])
            ]
        else:
            header = ["Indicador", "Valor"]
            rows = [[key, value] for key, value in payload.get("kpis", {}).items()]
        return header, rows

    def _csv_response(
        self,
        report_type: str,
        header: list[str],
        rows: list[list],
    ) -> HttpResponse:
        output = StringIO()
        writer = csv.writer(output, delimiter=";")
        writer.writerow(header)
        writer.writerows(rows)
        response = HttpResponse(
            "﻿" + output.getvalue(),
            content_type="text/csv; charset=utf-8",
        )
        return _private_headers(response, f"relatorio-{report_type}.csv")

    def _pdf_response(
        self,
        report_type: str,
        header: list[str],
        rows: list[list],
        params,
    ) -> HttpResponse | Response:
        try:
            pdf_bytes = HTML(string=self._pdf_html(report_type, header, rows, params)).write_pdf()
        except PdfRendererUnavailable:
            return Response(
                PDF_UNAVAILABLE_RESPONSE,
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        return _private_headers(response, f"relatorio-{report_type}.pdf")

    @staticmethod
    def _pdf_html(report_type: str, header: list[str], rows: list[list], params) -> str:
        def cell(value: Any) -> str:
            return html.escape("" if value is None else str(value), quote=True)

        period = ""
        if params.get("start_date") or params.get("end_date"):
            period = (
                f"<p class=\"meta\">Período: {cell(params.get('start_date') or '...')}"
                f" a {cell(params.get('end_date') or '...')}</p>"
            )
        head = "".join(f"<th>{cell(name)}</th>" for name in header)
        body = "".join(
            "<tr>" + "".join(f"<td>{cell(value)}</td>" for value in row) + "</tr>"
            for row in rows
        ) or f'<tr><td colspan="{len(header)}">Nenhum registro no período.</td></tr>'
        generated = timezone.localtime().strftime("%d/%m/%Y %H:%M")
        landscape = len(header) > 6
        return f"""<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<style>
@page {{ size: A4 {'landscape' if landscape else 'portrait'}; margin: 16mm 14mm; }}
body {{ font-family: DejaVu Sans, sans-serif; color: #172033; font-size: 9pt; }}
h1 {{ font-size: 15pt; margin: 0 0 4px; }}
.meta {{ color: #64748b; font-size: 8.5pt; margin: 0 0 12px; }}
table {{ width: 100%; border-collapse: collapse; }}
th {{ text-align: left; background: #f1f5f9; border-bottom: 1px solid #cbd5e1; padding: 5px 6px; }}
td {{ border-bottom: 1px solid #e2e8f0; padding: 4px 6px; vertical-align: top; }}
</style>
</head>
<body>
<h1>{cell(REPORT_TITLES.get(report_type, "Relatório"))}</h1>
{period}
<p class="meta">Gerado em {generated} · {len(rows)} registro(s)</p>
<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>
</body>
</html>"""
