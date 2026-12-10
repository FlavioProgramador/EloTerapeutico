"""Filtros de documentos gerados."""

from django.db.models import Q
from django.utils import timezone
from django_filters import rest_framework as filters

from apps.documents.models import GeneratedDocument


class GeneratedDocumentFilter(filters.FilterSet):
    search = filters.CharFilter(method="filter_search")
    date_from = filters.DateFilter(field_name="created_at", lookup_expr="date__gte")
    date_to = filters.DateFilter(field_name="created_at", lookup_expr="date__lte")
    # Situação com o paciente; usa as anotações de ``with_delivery``.
    delivery = filters.ChoiceFilter(
        method="filter_delivery",
        choices=(
            ("not_sent", "Não enviado"),
            ("waiting", "Enviado, ainda não baixou"),
            ("expired", "Link vencido sem download"),
            ("downloaded", "Baixado"),
        ),
    )

    class Meta:
        model = GeneratedDocument
        fields = ("patient", "professional", "document_type", "category", "status")

    def filter_search(self, queryset, name, value):
        return queryset.filter(
            Q(title__icontains=value)
            | Q(document_number__icontains=value)
            | Q(patient__full_name__icontains=value)
            | Q(patient__social_name__icontains=value)
        )

    def filter_delivery(self, queryset, name, value):
        if value == "downloaded":
            return queryset.filter(downloaded_at__isnull=False)
        pending = queryset.filter(status=GeneratedDocument.Status.COMPLETED, downloaded_at__isnull=True)
        if value == "not_sent":
            return pending.filter(shared_at__isnull=True)
        now = timezone.now()
        if value == "expired":
            return pending.filter(shared_at__isnull=False, link_expires_at__lte=now)
        return pending.filter(shared_at__isnull=False, link_expires_at__gt=now)
