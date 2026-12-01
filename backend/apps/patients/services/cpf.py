"""Unicidade de CPF dentro da organização.

O banco garante CPF único por organização (``patient_org_cpf_uniq``). As
validações de formulário seguem a mesma regra: procurar em todas as clínicas
impediria a mesma pessoa de ser atendida em dois consultórios e revelaria que
o CPF existe em outro lugar.
"""

from __future__ import annotations

from ..models import Patient


def organization_for_serializer(serializer) -> object | None:
    """Organização do contexto do serializer: explícita, da requisição ou do paciente."""

    context = getattr(serializer, "context", {}) or {}
    organization = context.get("organization")
    if organization is None:
        organization = getattr(context.get("request"), "organization", None)
    if organization is None and getattr(serializer, "instance", None) is not None:
        organization = getattr(serializer.instance, "organization", None)
    return organization


def cpf_in_use(cpf: str, *, organization, exclude_pk=None) -> bool:
    """Diz se o CPF já pertence a outro paciente da mesma organização.

    Sem organização conhecida não há como checar sem consultar outras
    clínicas; nesse caso a restrição do banco continua valendo.
    """

    if not cpf or organization is None:
        return False
    queryset = Patient.all_objects.filter(organization=organization, cpf=cpf)
    if exclude_pk is not None:
        queryset = queryset.exclude(pk=exclude_pk)
    return queryset.exists()


def cpfs_in_use(cpfs: set[str], *, organization) -> set[str]:
    if not cpfs or organization is None:
        return set()
    found = Patient.all_objects.filter(organization=organization, cpf__in=cpfs).values_list("cpf", flat=True)
    return {cpf for cpf in found if cpf}
