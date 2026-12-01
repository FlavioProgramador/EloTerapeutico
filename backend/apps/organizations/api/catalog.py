"""Base dos cadastros da organização (tipos, convênios, categorias, fornecedores)."""

from __future__ import annotations

from typing import Any

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import ProtectedError
from rest_framework import serializers, viewsets
from rest_framework.permissions import BasePermission
from rest_framework.response import Response

from apps.organizations.permissions import has_capability
from apps.organizations.services.audit import audit_organization_action
from apps.organizations.services.tenant_context import ensure_request_organization


class CatalogPermission(BasePermission):
    """Leitura por ``view_capabilities`` (qualquer uma); escrita por ``manage_capability``."""

    def has_permission(self, request, view) -> bool:
        if not request.user or not request.user.is_authenticated:
            return False
        _, membership = ensure_request_organization(request=request, required=True)
        if request.method in {"GET", "HEAD", "OPTIONS"}:
            return any(has_capability(membership, item) for item in view.view_capabilities)
        return view.can_manage(membership)


class CatalogSerializer(serializers.ModelSerializer):
    """Nome único na organização, sem diferenciar maiúsculas."""

    def validate_name(self, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise serializers.ValidationError("Informe o nome.")
        model = self.Meta.model
        rows = model.objects.filter(organization=self.context["request"].organization, name__iexact=value)
        instance: Any = self.instance
        if instance is not None:
            rows = rows.exclude(pk=instance.pk)
        if rows.exists():
            raise serializers.ValidationError("Já existe um cadastro com esse nome.")
        return value


class CatalogViewSet(viewsets.ModelViewSet):
    permission_classes = [CatalogPermission]
    pagination_class = None
    view_capabilities: tuple[str, ...] = ("organization.view",)

    manage_capability: str

    def can_manage(self, membership) -> bool:
        return has_capability(membership, self.manage_capability)

    def catalog_queryset(self, organization):
        return super().get_queryset().filter(organization=organization)

    def get_queryset(self):
        # Na geração do OpenAPI não há organização na requisição.
        queryset = self.catalog_queryset(getattr(self.request, "organization", None))
        if self.request.query_params.get("active") == "1":
            queryset = queryset.filter(is_active=True)
        return queryset

    def _audit(self, instance, operation: str) -> None:
        # Sem valores: só qual cadastro mudou.
        audit_organization_action(
            action="UPDATE",
            actor=self.request.user,
            organization=self.request.organization,
            request=self.request,
            metadata={"operation": f"{instance._meta.model_name}_{operation}", "object_id": instance.pk},
        )

    @transaction.atomic
    def perform_create(self, serializer):
        self._audit(serializer.save(organization=self.request.organization), "created")

    @transaction.atomic
    def perform_update(self, serializer):
        try:
            self._audit(serializer.save(), "updated")
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages) from exc

    def is_in_use(self, instance) -> bool:
        return False

    def destroy(self, request, *args, **kwargs):
        """Em uso ou do sistema: desativa, para o histórico não mudar. Senão, apaga."""

        instance = self.get_object()
        pk = instance.pk
        keep = getattr(instance, "is_system", False) or self.is_in_use(instance)
        if not keep:
            try:
                with transaction.atomic():
                    instance.delete()
            except ProtectedError:
                keep = True
        instance.pk = pk
        if keep:
            instance.is_active = False
            instance.save(update_fields=["is_active", "updated_at"])
        self._audit(instance, "deactivated" if keep else "deleted")
        return Response({"deactivated": keep})
