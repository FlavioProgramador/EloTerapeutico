"""O que a pessoa pode ver: recorte por clínica, papel e terapeuta.

Pacientes, sessões e lançamentos passam por aqui, com os mesmos filtros das
telas. Formulários, documentos e resumos usam os seletores dos seus módulos.
"""

from __future__ import annotations

from apps.organizations.permissions import is_limited

from .base import ToolContext, ToolError


def _patients(ctx: ToolContext):
    from apps.patients.selectors.patients import patients_accessible_to

    return patients_accessible_to(ctx.user, organization=ctx.organization, membership=ctx.membership)


def _appointments(ctx: ToolContext):
    """Mesmo recorte da agenda (ScopedAgendaMixin)."""

    from apps.scheduling.models import Appointment

    queryset = Appointment.objects.filter(organization=ctx.organization)
    if is_limited(ctx.membership, "scheduling"):
        queryset = queryset.filter(therapist=ctx.user)
    return queryset


def _transactions(ctx: ToolContext):
    from apps.finances.selectors.financial_transactions import transactions_accessible_to

    return transactions_accessible_to(ctx.user, organization=ctx.organization, membership=ctx.membership)


def _patient(ctx: ToolContext, value, *, required: bool = True):
    """Aceita "P3" ou "[P3]" e confere se a pessoa pode ver o paciente."""

    raw = str(value or "").strip().strip("[]").upper()
    if not raw:
        if required:
            raise ToolError("Informe o paciente pelo marcador, por exemplo P3. Use buscar_paciente se precisar.")
        return None
    patient_id = ctx.tokens.refs.get(raw)
    patient = _patients(ctx).filter(pk=patient_id).first() if patient_id else None
    if patient is None:
        raise ToolError(f"Paciente {raw} não encontrado. Use buscar_paciente para achar o marcador certo.")
    return patient


def _appointment(ctx: ToolContext, value):
    try:
        pk = int(str(value).strip().lstrip("#"))
    except (TypeError, ValueError) as exc:
        raise ToolError("Informe o número da sessão (campo id de listar_sessoes).") from exc
    appointment = _appointments(ctx).filter(pk=pk).select_related("patient").first()
    if appointment is None:
        raise ToolError(f"Sessão {pk} não encontrada na sua agenda.")
    return appointment
