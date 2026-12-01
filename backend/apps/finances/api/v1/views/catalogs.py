"""API das categorias de despesa e dos fornecedores."""

from __future__ import annotations

from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.finances.api.v1.serializers.catalogs import (
    ExpenseCategorySerializer,
    SupplierBankSerializer,
    SupplierSerializer,
)
from apps.finances.selectors.catalogs import expense_categories, suppliers
from apps.finances.services.catalogs import update_supplier_bank
from apps.organizations.api.catalog import CatalogViewSet
from apps.organizations.permissions import has_capability


class ExpenseCategoryViewSet(CatalogViewSet):
    def catalog_queryset(self, organization):
        return expense_categories(organization)

    serializer_class = ExpenseCategorySerializer
    view_capabilities = ("finances.view",)
    manage_capability = "settings.expense_categories_manage"


class SupplierViewSet(CatalogViewSet):
    """A lista nunca traz dados bancários; eles têm rota própria, só para quem gere."""

    def catalog_queryset(self, organization):
        return suppliers(organization)

    serializer_class = SupplierSerializer
    view_capabilities = ("finances.view",)
    manage_capability = "settings.suppliers_manage"

    @action(detail=True, methods=["get", "patch"])
    def bank(self, request, pk=None):
        # Dado bancário pede a permissão de banco; gravar, também a do cadastro.
        action = "view" if request.method == "GET" else "manage"
        if not has_capability(request.organization_membership, f"settings.bank_{action}"):
            raise PermissionDenied("Seu papel não permite acessar os dados bancários de fornecedores.")
        supplier = self.get_object()
        if request.method == "PATCH":
            serializer = SupplierBankSerializer(supplier, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)
            supplier = update_supplier_bank(supplier=supplier, data=dict(serializer.validated_data))
            self._audit(supplier, "bank_updated")
        return Response(SupplierBankSerializer(supplier).data, headers={"Cache-Control": "no-store"})
