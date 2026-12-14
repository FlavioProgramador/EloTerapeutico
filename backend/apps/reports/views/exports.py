"""Exportação CSV e PDF dos relatórios disponíveis."""

import csv
from io import StringIO
from typing import Any

from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.negotiation import DefaultContentNegotiation
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.core.pdf_engine import PdfRendererUnavailable
from apps.organizations.services.tenant_context import ensure_request_organization
from apps.reports.permissions import CanExportReports
from apps.reports.services import (
    appointments_report,
    financial_report,
    online_scheduling_report,
    patients_report,
)
from apps.reports.services.export_document import (
    build_export_document,
    report_branding,
)
from apps.reports.services.pdf_report import render_report_pdf
from apps.reports.services.periods import safe_int
from apps.reports.views.reports import INVALID_PERIOD_RESPONSE

REPORT_BUILDERS = {
    "appointments": appointments_report,
    "patients": patients_report,
    "financial": financial_report,
    "online-scheduling": online_scheduling_report,
}
# A tela pagina de 25 em 25; o arquivo leva a lista inteira até estes limites.
# O PDF é menor porque cada linha vira papel (1.000 linhas dão umas 35 páginas).
PDF_ROW_LIMIT = 1_000
CSV_ROW_LIMIT = 10_000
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
                self._builder_params(request.query_params),
                organization=organization,
                table_limit=PDF_ROW_LIMIT if export_format == "pdf" else CSV_ROW_LIMIT,
            )
        except ValueError:
            return Response(
                INVALID_PERIOD_RESPONSE,
                status=status.HTTP_400_BAD_REQUEST,
            )

        if export_format == "pdf":
            response = self._pdf_response(request, organization, report_type, payload)
        else:
            header, rows = self._table(report_type, payload)
            response = self._csv_response(report_type, header, rows)
        if response.status_code == status.HTTP_200_OK:
            log_access(
                request,
                AuditLog.Action.EXPORT,
                obj_repr=f"Relatório exportado: {report_type} ({export_format})",
            )
        return response

    @staticmethod
    def _builder_params(query_params):
        """Filtros do relatório sem os parâmetros da própria exportação.

        ``type`` aqui é o tipo de relatório, mas o builder financeiro lê ``type``
        como tipo de lançamento: repassado, ``type=financial`` zerava a tabela.
        """

        params = query_params.copy()
        params.pop("type", None)
        params.pop("format", None)
        return params

    @staticmethod
    def _table(report_type: str, payload: dict[str, Any]) -> tuple[list[str], list[list]]:
        """Cabeçalho e linhas do CSV (valores crus, para planilha)."""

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
        request,
        organization,
        report_type: str,
        payload: dict[str, Any],
    ) -> HttpResponse | Response:
        document = build_export_document(
            report_type,
            payload,
            branding=report_branding(request.user, organization),
            generated_at=timezone.localtime(),
            risk_days=safe_int(request.query_params.get("risk_days"), 30, 1, 3650),
        )
        try:
            pdf_bytes = render_report_pdf(document)
        except PdfRendererUnavailable:
            return Response(
                PDF_UNAVAILABLE_RESPONSE,
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        return _private_headers(response, f"relatorio-{report_type}.pdf")


__all__ = ["ReportExportView"]
