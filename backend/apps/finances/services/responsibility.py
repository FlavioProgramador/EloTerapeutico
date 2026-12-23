"""Profissional responsável por um lançamento ou mensalidade."""

from __future__ import annotations

from apps.finances.exceptions import FinancialOwnershipError
from apps.finances.selectors.ownership import clinic_owner
from apps.organizations.permissions import is_limited


def resolve_therapist(*, membership, patient=None, appointment=None, current=None):
    """Decide pelo vínculo na clínica, nunca por ``User.role``.

    Quem só alcança o próprio financeiro responde pelo que lança. Quem alcança a clínica toda
    lança em nome de quem atendeu a consulta ou acompanha o paciente; sem nenhum dos dois, o
    lançamento é da clínica e fica com o proprietário, como a despesa de repasse.
    Na edição (``current``) o responsável só muda quando a consulta ou o paciente mudam.
    """

    if is_limited(membership, "finances"):
        return membership.user
    if current is not None and patient == current.patient and appointment == current.appointment:
        return current.therapist
    if appointment is not None:
        return appointment.therapist
    if patient is not None:
        return patient.therapist
    owner = clinic_owner(membership.organization)
    if owner is None:
        raise FinancialOwnershipError("A clínica não tem um proprietário ativo.")
    return owner
