"""API de nota fiscal e Receita Saúde. O Elo organiza; não emite nem transmite nada."""

from __future__ import annotations

from typing import Any, cast

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import FileResponse, Http404, HttpResponse
from drf_spectacular.utils import extend_schema
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditLog
from apps.audit.services import log_access
from apps.finances.api.v1.serializers.fiscal import (
    CarneLeaoConfirmSerializer,
    FiscalMonthSerializer,
    FiscalSettingsSerializer,
    InvoiceFileSerializer,
    InvoiceSerializer,
    ReceitaSaudeSerializer,
)
from apps.finances.models import FiscalDocument, FiscalSettings
from apps.finances.selectors import fiscal as selectors
from apps.finances.services import fiscal as service
from apps.finances.services.carne_leao import OCCUPATIONS, build_month
from apps.organizations.api.v1.clinic_views import can_manage_bank
from apps.organizations.permissions import has_capability, practices
from apps.organizations.services.tenant_context import ensure_request_organization


class FiscalPermission(BasePermission):
    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        _, membership = ensure_request_organization(request=request, required=True)
        return has_capability(membership, "finances.view")


def _raise(exc: DjangoValidationError) -> ValidationError:
    if hasattr(exc, "error_dict"):
        return ValidationError(exc.message_dict)
    return ValidationError({"detail": exc.messages[0]})


class FiscalView(APIView):
    permission_classes = [FiscalPermission]

    @property
    def scope(self) -> dict[str, Any]:
        request = cast(Any, self.request)
        return {
            "user": request.user,
            "organization": request.organization,
            "membership": request.organization_membership,
        }

    @property
    def manages(self) -> bool:
        """Notas são da clínica: gestão ou financeiro, nunca o terapeuta da equipe."""

        return can_manage_bank(self.scope["membership"])

    def require_manager(self) -> None:
        if not self.manages:
            raise PermissionDenied("Seu papel não permite registrar notas fiscais.")

    def month_rows(self) -> list[dict[str, Any]]:
        query = FiscalMonthSerializer(data=cast(Any, self.request).query_params)
        query.is_valid(raise_exception=True)
        return selectors.month_rows(**self.scope, month=query.validated_data["month"], with_cpf=self.manages)

    def document(self, pk: int) -> FiscalDocument:
        document = selectors.document_for(**self.scope, pk=pk)
        if document is None:
            raise Http404
        return document


@extend_schema(tags=["finances"], request=FiscalSettingsSerializer, responses=FiscalSettingsSerializer)
class FiscalSettingsView(FiscalView):
    def _respond(self) -> Response:
        organization, membership = self.scope["organization"], self.scope["membership"]
        config = selectors.fiscal_settings(organization)
        return Response(
            {
                **FiscalSettingsSerializer(config).data,
                "checklist": selectors.invoice_checklist(organization, config),
                "service_items": [
                    {"code": code, "label": label} for code, label in FiscalSettings.ServiceItem.choices
                ],
                "can_manage": has_capability(membership, "settings.invoice_manage"),
            }
        )

    def get(self, request):
        if not has_capability(self.scope["membership"], "settings.invoice_view"):
            raise PermissionDenied("Seu papel não permite ver a configuração da nota fiscal.")
        return self._respond()

    def patch(self, request):
        organization, membership = self.scope["organization"], self.scope["membership"]
        if not has_capability(membership, "settings.invoice_manage"):
            raise PermissionDenied("Seu papel não permite alterar a nota fiscal.")
        serializer = FiscalSettingsSerializer(
            selectors.fiscal_settings(organization), data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        try:
            service.update_fiscal_settings(
                actor=request.user, organization=organization, data=dict(serializer.validated_data), request=request
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return self._respond()


@extend_schema(tags=["finances"], parameters=[FiscalMonthSerializer])
class InvoiceMonthView(FiscalView):
    def get(self, request):
        rows = self.month_rows()
        organization = self.scope["organization"]
        config = selectors.fiscal_settings(organization)
        return Response(
            {
                "can_manage": self.manages,
                "enabled": config.enabled,
                "checklist": selectors.invoice_checklist(organization, config),
                "description": config.description,
                "charges": rows,
            },
            headers={"Cache-Control": "no-store"},
        )


@extend_schema(tags=["finances"], parameters=[FiscalMonthSerializer])
class InvoiceExportView(FiscalView):
    def get(self, request):
        self.require_manager()
        rows = self.month_rows()
        month = request.query_params["month"]
        log_access(request, AuditLog.Action.EXPORT, obj_repr=f"Notas do mês {month} ({len(rows)} cobranças)")
        # BOM: o Excel abre com acentos certos.
        response = HttpResponse("﻿" + service.month_csv(rows), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="notas-{month}.csv"'
        response["Cache-Control"] = "private, no-store"
        return response


@extend_schema(tags=["finances"], request=InvoiceSerializer)
class InvoiceView(FiscalView):
    """``pk`` é o id da cobrança."""

    def put(self, request, pk: int):
        self.require_manager()
        charge = selectors.charge_for(**self.scope, pk=pk)
        if charge is None:
            raise Http404
        serializer = InvoiceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            document = service.record_invoice(
                actor=request.user, charge=charge, request=request, **serializer.validated_data
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return Response({"number": document.number, "issued_on": document.issued_on, "link": document.link})

    def delete(self, request, pk: int):
        document = self.document(pk)
        if document.kind == FiscalDocument.Kind.INVOICE:
            self.require_manager()
        elif document.transaction.therapist_id != request.user.pk:
            # O recibo do Receita Saúde é pessoal do profissional.
            raise PermissionDenied("Só o profissional que emitiu o recibo pode desfazer o registro.")
        service.remove_document(actor=request.user, document=document, request=request)
        return Response(status=204)


@extend_schema(tags=["finances"], request=InvoiceFileSerializer)
class InvoiceFileView(FiscalView):
    parser_classes = [MultiPartParser]

    def get(self, request, pk: int):
        document = self.document(pk)
        if not document.file:
            raise Http404
        try:
            handle = document.file.open("rb")
        except OSError as exc:
            raise Http404 from exc
        log_access(request, AuditLog.Action.EXPORT, obj_repr=f"Nota fiscal da cobrança {pk}")
        response = FileResponse(handle, as_attachment=True, filename=f"nota-{pk}.pdf", content_type="application/pdf")
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def post(self, request, pk: int):
        self.require_manager()
        serializer = InvoiceFileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            service.attach_file(
                actor=request.user,
                document=self.document(pk),
                upload=serializer.validated_data["file"],
                request=request,
            )
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return Response({"has_file": True})


class _ReceitaSaudeBase(FiscalView):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not practices(request.organization_membership):
            raise PermissionDenied("O Receita Saúde é de quem atende.")


@extend_schema(tags=["finances"], request=ReceitaSaudeSerializer, responses=ReceitaSaudeSerializer)
class ReceitaSaudeView(_ReceitaSaudeBase):
    """Sempre do próprio profissional: o recibo é emitido como pessoa física."""

    def _respond(self) -> Response:
        scope = {"organization": self.scope["organization"], "therapist": self.scope["user"]}
        patients = selectors.patients_without_cpf(**scope)
        return Response(
            {
                **ReceitaSaudeSerializer(selectors.receita_saude_settings(**scope)).data,
                "occupations": [{"code": code, "label": label} for code, label in OCCUPATIONS.items()],
                "patients": patients[:50],
                "patients_total": len(patients),
            },
            headers={"Cache-Control": "no-store"},
        )

    def get(self, request):
        return self._respond()

    def patch(self, request):
        serializer = ReceitaSaudeSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        service.update_receita_saude(
            actor=request.user,
            organization=self.scope["organization"],
            data=dict(serializer.validated_data),
            request=request,
        )
        return self._respond()


@extend_schema(tags=["finances"], request=CarneLeaoConfirmSerializer)
class CarneLeaoConfirmView(_ReceitaSaudeBase):
    """Depois de importar no Carnê-Leão: as cobranças passam a ter recibo e não entram de novo."""

    def post(self, request):
        serializer = CarneLeaoConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        month = serializer.validated_data["month"]
        organization = self.scope["organization"]
        config = selectors.receita_saude_settings(organization=organization, therapist=request.user)
        export = build_month(
            organization=organization,
            therapist=request.user,
            year=month.year,
            month=month.month,
            occupation=config.occupation,
        )
        created = service.confirm_receita_saude(
            actor=request.user,
            organization=organization,
            export=export,
            transaction_ids=serializer.validated_data["transactions"],
            request=request,
        )
        return Response({"confirmed": created})
