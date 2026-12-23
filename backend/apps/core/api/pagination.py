# mypy: ignore-errors
"""Paginação compartilhada pela API REST."""

from django.db.models import QuerySet
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response


def with_tiebreaker(queryset):
    """Completa a ordem da lista com a chave primária.

    Com valores iguais (mesmo dia, mesmo nome), o banco pode devolver uma ordem
    diferente em cada consulta, e a paginação repete ou pula itens. O desempate
    segue o sentido do último campo: a lista do mais novo para o mais antigo
    continua assim entre os empatados.
    """
    if not isinstance(queryset, QuerySet) or not queryset.ordered:
        return queryset
    query = queryset.query
    if query.is_sliced or query.combinator or query.distinct_fields or query.extra_order_by or query.values_select:
        return queryset
    ordering = tuple(query.order_by or query.get_meta().ordering)
    if not ordering:  # ``none()`` se declara ordenado mesmo sem ordem
        return queryset
    primary_key = query.get_meta().pk.name
    if {"pk", "-pk", primary_key, f"-{primary_key}"}.intersection(item for item in ordering if isinstance(item, str)):
        return queryset
    last = ordering[-1]
    descending = last.startswith("-") if isinstance(last, str) else getattr(last, "descending", False)
    return queryset.order_by(*ordering, "-pk" if descending else "pk")


class StableOrderingMixin:
    """Paginador em que itens empatados não se repetem nem somem entre as páginas."""

    def paginate_queryset(self, queryset, request, view=None):
        return super().paginate_queryset(with_tiebreaker(queryset), request, view=view)


class StandardResultsPagination(StableOrderingMixin, PageNumberPagination):
    """Padroniza paginação por número de página em todos os endpoints.

    A resposta agrupa os metadados em ``pagination`` e mantém os itens em
    ``results``. O cliente pode alterar ``page_size`` até o limite de 100
    registros por requisição.
    """

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100
    page_query_param = "page"

    def get_paginated_response(self, data):
        """Monta a resposta paginada usada pelo frontend.

        Args:
            data: Coleção já serializada correspondente à página atual.

        Returns:
            Resposta HTTP contendo contagem, páginas, links de navegação e
            resultados serializados.
        """
        return Response(
            {
                "pagination": {
                    "count": self.page.paginator.count,
                    "total_pages": self.page.paginator.num_pages,
                    "current_page": self.page.number,
                    "next": self.get_next_link(),
                    "previous": self.get_previous_link(),
                },
                "results": data,
            }
        )

    def get_paginated_response_schema(self, schema):
        """Descreve no OpenAPI o envelope de paginação customizado.

        Args:
            schema: Schema OpenAPI dos itens presentes em ``results``.

        Returns:
            Objeto OpenAPI com metadados de paginação e lista de resultados.
        """
        return {
            "type": "object",
            "properties": {
                "pagination": {
                    "type": "object",
                    "properties": {
                        "count": {"type": "integer"},
                        "total_pages": {"type": "integer"},
                        "current_page": {"type": "integer"},
                        "next": {"type": "string", "nullable": True},
                        "previous": {"type": "string", "nullable": True},
                    },
                },
                "results": schema,
            },
        }
