"""Serializers das categorias de despesa e dos fornecedores."""

from __future__ import annotations

from rest_framework import serializers

from apps.finances.models import ExpenseCategory, Supplier
from apps.organizations.api.catalog import CatalogSerializer
from apps.organizations.api.v1.clinic_serializers import _document
from apps.users.api.serializers import PaymentDetailsSerializer


class ExpenseCategorySerializer(CatalogSerializer):
    class Meta:
        model = ExpenseCategory
        fields = ["id", "name", "description", "color", "kind", "is_system", "is_active"]
        read_only_fields = ["kind", "is_system"]


class SupplierSerializer(CatalogSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True, default="")
    has_bank = serializers.SerializerMethodField()

    class Meta:
        model = Supplier
        fields = [
            "id",
            "name",
            "document",
            "email",
            "phone",
            "contact_name",
            "notes",
            "category",
            "category_name",
            "has_bank",
            "is_active",
        ]

    def get_has_bank(self, obj) -> bool:
        return bool(obj.pix_key or obj.bank_account)

    def validate_document(self, value):
        return _document(value)

    def validate_category(self, value):
        if value is not None and value.organization_id != self.context["request"].organization.pk:
            raise serializers.ValidationError("Categoria inválida.")
        return value


class SupplierBankSerializer(PaymentDetailsSerializer):
    class Meta(PaymentDetailsSerializer.Meta):
        model = Supplier
