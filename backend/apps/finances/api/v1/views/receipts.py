"""Recibo em PDF de uma cobrança paga e arquivo mensal do Carnê-Leão (Receita Saúde)."""

from __future__ import annotations

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import FileResponse, HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.finances.selectors.fiscal import receita_saude_settings
from apps.finances.services.carne_leao import OCCUPATIONS, build_month, render_file
from apps.finances.services.receipts import issue_receipt
from apps.organizations.permissions import has_capability
from apps.organizations.services.tenant_context import ensure_request_organization


class ReceiptActionsMixin:
    @action(detail=True, methods=["post"], url_path="receipt")
    def receipt(self, request, pk=None):
        charge = self.get_object()
        _, membership = ensure_request_organization(request=request, required=True)
        if not has_capability(membership, "finances.manage"):
            raise PermissionDenied("Sem permissão para emitir recibos.")
        try:
            document = issue_receipt(financial_transaction=charge)
        except DjangoValidationError as exc:
            raise ValidationError({"detail": " ".join(exc.messages)}) from exc
        log_access(request, AuditLog.Action.EXPORT, obj=charge, obj_repr=f"Recibo {document.document_number}")
        response = FileResponse(
            document.pdf_file.open("rb"),
            as_attachment=True,
            filename=f"recibo-{document.document_number}.pdf",
            content_type="application/pdf",
        )
        response["Cache-Control"] = "private, no-store"
        response["X-Receipt-Number"] = document.document_number
        return response


def _period(request) -> tuple[int, int]:
    raw = request.query_params.get("month", "")
    try:
        year, month = (int(part) for part in raw.split("-"))
        if not 1 <= month <= 12 or not 2020 <= year <= timezone.localdate().year:
            raise ValueError
    except ValueError as exc:
        raise ValidationError({"month": "Informe o mês no formato AAAA-MM."}) from exc
    return year, month


class _CarneLeaoBase(APIView):
    def _export(self, request):
        organization, membership = ensure_request_organization(request=request, required=True)
        if not has_capability(membership, "finances.view"):
            raise PermissionDenied("Sem acesso ao financeiro.")
        year, month = _period(request)
        occupation = (
            request.query_params.get("occupation")
            or receita_saude_settings(organization=organization, therapist=request.user).occupation
        )
        # Sempre do próprio profissional: o CPF do arquivo tem de ser o do login no Carnê-Leão.
        return build_month(organization=organization, therapist=request.user, year=year, month=month, occupation=occupation)


class CarneLeaoPreviewView(_CarneLeaoBase):
    def get(self, request):
        export = self._export(request)
        return Response(
            {
                "month": f"{export.year}-{export.month:02d}",
                "occupations": [{"code": code, "label": label} for code, label in OCCUPATIONS.items()],
                "lines": len(export.lines),
                "total": str(export.total),
                "blocking": export.blocking,
                "skipped": export.skipped,
                "transactions": export.transactions,
                "with_invoice": export.with_invoice,
                "confirmed": export.confirmed,
                "can_download": export.can_download,
            }
        )


class CarneLeaoFileView(_CarneLeaoBase):
    def get(self, request):
        export = self._export(request)
        if not export.can_download:
            return Response(
                {"blocking": export.blocking or ["Nenhum pagamento com CPF completo neste mês."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        log_access(
            request,
            AuditLog.Action.EXPORT,
            obj_repr=f"Carnê-Leão {export.year}-{export.month:02d} ({len(export.lines)} lançamentos)",
        )
        response = HttpResponse(render_file(export), content_type="text/csv; charset=windows-1252")
        response["Content-Disposition"] = f'attachment; filename="carne-leao-{export.year}-{export.month:02d}.csv"'
        response["Cache-Control"] = "private, no-store"
        return response
