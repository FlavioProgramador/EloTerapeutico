"""Filtros validados e paginados para a listagem de pacientes.

Este módulo evita importar o model ``Patient`` durante a carga inicial do app.
A ``main`` mantém um módulo de compatibilidade que importa estes filtros a partir
do ``apps.patients.__init__``; importar models nessa fase dispara
``AppRegistryNotReady`` antes de o Django concluir o registro das aplicações.
Todos os filtros são declarados explicitamente e recebem o model do queryset em
tempo de execução pelo django-filter.
"""

import unicodedata

from django.db.models import Q
from django.utils import timezone
from django_filters import rest_framework as filters

# Letras que podem vir com acento no nome cadastrado.
_ACCENT_CLASSES = {
    "a": "aáàâãä",
    "e": "eéèêë",
    "i": "iíìîï",
    "o": "oóòôõö",
    "u": "uúùûü",
    "c": "cç",
    "n": "nñ",
}
_REGEX_SPECIAL = set(".^$*+?()[]{}|\\")


def accent_insensitive_pattern(term: str) -> str:
    """Expressão regular que casa o termo com ou sem acento ("joao" acha "João").

    Funciona em PostgreSQL e SQLite sem extensão: cada vogal vira uma classe
    com as variações acentuadas, e os caracteres especiais são escapados.
    """

    folded = "".join(char for char in unicodedata.normalize("NFD", term.lower()) if unicodedata.category(char) != "Mn")
    parts = []
    for char in folded:
        if char in _ACCENT_CLASSES:
            variants = _ACCENT_CLASSES[char]
            parts.append(f"[{variants}{variants.upper()}]")
        elif char in _REGEX_SPECIAL:
            parts.append("\\" + char)
        else:
            parts.append(char)
    return "".join(parts)


PATIENT_STATUS_CHOICES = (
    ("active", "Ativo"),
    ("evaluation", "Em avaliação"),
    ("waiting_return", "Aguardando retorno"),
    ("discharged", "Alta"),
    ("inactive", "Encerrado"),
    ("archived", "Arquivado"),
)

PATIENT_MODALITY_CHOICES = (
    ("in_person", "Presencial"),
    ("online", "Online"),
    ("hybrid", "Híbrido"),
)

PATIENT_PAYER_TYPE_CHOICES = (
    ("private", "Particular"),
    ("insurance", "Convênio"),
)

PATIENT_ATTENDANCE_TYPE_CHOICES = (
    ("individual", "Individual"),
    ("couple", "Casal"),
    ("family", "Familiar"),
    ("group", "Grupo"),
    ("other", "Outro"),
)


class PatientFilter(filters.FilterSet):
    search = filters.CharFilter(method="filter_search")
    status = filters.MultipleChoiceFilter(choices=PATIENT_STATUS_CHOICES)
    therapist = filters.NumberFilter(field_name="therapist_id")
    professional = filters.NumberFilter(method="filter_professional")
    modality = filters.ChoiceFilter(choices=PATIENT_MODALITY_CHOICES)
    payer_type = filters.ChoiceFilter(choices=PATIENT_PAYER_TYPE_CHOICES)
    attendance_type = filters.ChoiceFilter(
        choices=PATIENT_ATTENDANCE_TYPE_CHOICES,
    )
    insurance = filters.CharFilter(
        field_name="insurance_name",
        lookup_expr="icontains",
    )
    tag = filters.CharFilter(method="filter_tag")
    no_next_session = filters.BooleanFilter(method="filter_no_next_session")
    has_anamnesis = filters.BooleanFilter(field_name="has_anamnesis")
    birth_date_gte = filters.DateFilter(
        field_name="birth_date",
        lookup_expr="gte",
    )
    birth_date_lte = filters.DateFilter(
        field_name="birth_date",
        lookup_expr="lte",
    )
    created_from = filters.IsoDateTimeFilter(
        field_name="created_at",
        lookup_expr="gte",
    )
    created_to = filters.IsoDateTimeFilter(
        field_name="created_at",
        lookup_expr="lte",
    )
    created_at_gte = filters.DateTimeFilter(
        field_name="created_at",
        lookup_expr="gte",
    )
    created_at_lte = filters.DateTimeFilter(
        field_name="created_at",
        lookup_expr="lte",
    )
    birthday_month = filters.NumberFilter(method="filter_birthday_month")
    birthdays = filters.BooleanFilter(method="filter_birthdays")
    reminders_enabled = filters.BooleanFilter()
    pending_evolution = filters.BooleanFilter(method="filter_pending_evolution")

    def filter_search(self, queryset, name, value):
        term = (value or "").strip()
        if not term:
            return queryset

        digits = "".join(filter(str.isdigit, term))
        pattern = accent_insensitive_pattern(term)
        criteria = (
            Q(full_name__icontains=term)
            | Q(social_name__icontains=term)
            | Q(full_name__iregex=pattern)
            | Q(social_name__iregex=pattern)
            | Q(email__icontains=term)
            | Q(phone__icontains=term)
            | Q(whatsapp__icontains=term)
        )

        if digits:
            phone_variants = {digits}
            if len(digits) == 10:
                phone_variants.add(f"({digits[:2]}) {digits[2:6]}-{digits[6:]}")
            elif len(digits) == 11:
                phone_variants.add(f"({digits[:2]}) {digits[2:7]}-{digits[7:]}")

            criteria |= Q(cpf__icontains=digits)
            for phone_value in phone_variants:
                criteria |= Q(phone__icontains=phone_value) | Q(whatsapp__icontains=phone_value)

        return queryset.filter(criteria).distinct()

    def filter_professional(self, queryset, name, value):
        if not value:
            return queryset
        return queryset.filter(
            Q(therapist_id=value)
            | Q(
                professional_links__professional_id=value,
                professional_links__is_active=True,
            )
        ).distinct()

    def filter_tag(self, queryset, name, value):
        return queryset.filter(tags__icontains=value) if value else queryset

    def filter_no_next_session(self, queryset, name, value):
        if value in (None, ""):
            return queryset
        return queryset.filter(next_session__isnull=value)

    def filter_birthday_month(self, queryset, name, value):
        if not value or value < 1 or value > 12:
            return queryset.none() if value else queryset
        return queryset.filter(birth_date__month=value)

    def filter_pending_evolution(self, queryset, name, value):
        """Pacientes com sessão realizada e sem evolução registrada.

        Só vale para quem pode ver prontuário: para recepção, financeiro e leitura,
        a existência de evolução já é informação clínica, e o filtro é ignorado.
        """
        if not value:
            return queryset
        from django.db.models import Exists

        from apps.organizations.permissions import has_capability
        from apps.organizations.services.tenant_context import ensure_request_organization
        from apps.patients.selectors.dashboard_queries import pending_evolution_appointments

        _organization, membership = ensure_request_organization(request=self.request, required=False)
        if not has_capability(membership, "records.view"):
            return queryset
        return queryset.filter(Exists(pending_evolution_appointments()))

    def filter_birthdays(self, queryset, name, value):
        if not value:
            return queryset
        return queryset.filter(
            birth_date__month=timezone.localdate().month,
        )
