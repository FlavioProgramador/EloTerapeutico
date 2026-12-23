"""Casos de uso de criação, edição e exclusão de transações."""

from __future__ import annotations

from decimal import Decimal

from django.db import transaction

from apps.finances.exceptions import (
    FinancialOwnershipError,
    InvalidPaymentTransitionError,
)
from apps.finances.models import FinancialTransaction, FiscalDocument
from apps.finances.selectors.ownership import clinic_owner
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import ALL, OWN, is_limited, scope_q


def _resolve_therapist(*, membership, patient=None, appointment=None, current=None):
    """Profissional responsável, decidido pelo vínculo na clínica (nunca por ``User.role``).

    Quem só alcança o próprio financeiro responde pelo que lança. Quem alcança a clínica toda
    lança em nome de quem atendeu a consulta ou acompanha o paciente; sem nenhum dos dois, o
    lançamento é da clínica e fica com o proprietário, como a despesa de repasse.
    Na edição o responsável só muda quando a consulta ou o paciente mudam.
    """

    if is_limited(membership, "finances"):
        return membership.user
    if current is not None and (
        (patient is None and appointment is None)
        or (patient == current.patient and appointment == current.appointment)
    ):
        return current.therapist
    if appointment is not None:
        return appointment.therapist
    if patient is not None:
        return patient.therapist
    owner = clinic_owner(membership.organization)
    if owner is None:
        raise FinancialOwnershipError("A clínica não tem um proprietário ativo.")
    return owner


def _resolve_membership(*, actor, organization=None, patient=None, appointment=None, current=None):
    if organization is not None:
        resolved = organization
    elif current is not None:
        resolved = current.organization
    elif appointment is not None:
        resolved = appointment.organization
    elif patient is not None:
        resolved = patient.organization
    else:
        memberships = OrganizationMembership.objects.filter(
            scope_q("finances", ALL, OWN),
            user=actor,
            status=OrganizationMembership.Status.ACTIVE,
        ).select_related("organization")
        resolved_membership = memberships.filter(is_default=True).first()
        if resolved_membership is None:
            first_two = list(memberships[:2])
            resolved_membership = first_two[0] if len(first_two) == 1 else None
        if resolved_membership is None:
            raise FinancialOwnershipError("Selecione uma organização para operar o financeiro.")
        resolved = resolved_membership.organization

    membership = OrganizationMembership.objects.filter(
        scope_q("finances", ALL, OWN),
        organization=resolved,
        user=actor,
        status=OrganizationMembership.Status.ACTIVE,
    ).select_related("organization", "user").first()
    if membership is None:
        raise FinancialOwnershipError("Você não possui acesso financeiro nesta organização.")
    if (
        is_limited(membership, "finances")
        and current is not None
        and current.therapist_id != actor.pk
    ):
        raise FinancialOwnershipError("Esta transação pertence a outro profissional.")
    return membership


def _validate_relationships(*, membership, therapist, patient=None, appointment=None):
    organization = membership.organization
    if patient is not None:
        if patient.organization_id != organization.pk:
            raise FinancialOwnershipError({"patient": "Este paciente pertence a outra organização."})
        if is_limited(membership, "finances") and patient.therapist_id != therapist.pk:
            raise FinancialOwnershipError({"patient": "Este paciente não pertence ao profissional informado."})
    if appointment is not None:
        if appointment.organization_id != organization.pk:
            raise FinancialOwnershipError({"appointment": "Esta consulta pertence a outra organização."})
        if appointment.therapist_id != therapist.pk:
            raise FinancialOwnershipError({"appointment": "Esta consulta não pertence ao profissional informado."})
        if patient is not None and appointment.patient_id != patient.pk:
            raise FinancialOwnershipError({"appointment": "A consulta não pertence ao paciente informado."})


@transaction.atomic
def create_financial_transaction(*, actor, validated_data: dict, organization=None):
    data = dict(validated_data)
    patient = data.get("patient")
    appointment = data.get("appointment")
    membership = _resolve_membership(
        actor=actor,
        organization=organization,
        patient=patient,
        appointment=appointment,
    )
    therapist = _resolve_therapist(membership=membership, patient=patient, appointment=appointment)
    _validate_relationships(
        membership=membership,
        therapist=therapist,
        patient=patient,
        appointment=appointment,
    )
    target_status = data.pop(
        "payment_status",
        FinancialTransaction.PaymentStatus.PENDING,
    )
    data.pop("source", None)
    data.pop("subscription", None)
    data.pop("paid_amount", None)
    data.pop("organization", None)
    data["organization"] = membership.organization
    data["therapist"] = therapist
    data["payment_status"] = FinancialTransaction.PaymentStatus.PENDING
    current = FinancialTransaction(**data)
    current.full_clean()
    current.save()
    if target_status not in {
        FinancialTransaction.PaymentStatus.PENDING,
        FinancialTransaction.PaymentStatus.PAID,
    }:
        raise InvalidPaymentTransitionError(
            {"payment_status": "O status inicial deve ser pendente ou pago."}
        )
    if target_status == FinancialTransaction.PaymentStatus.PAID:
        from apps.finances.services.payments import register_payment

        current = register_payment(
            financial_transaction=current,
            payment_method=data.get(
                "payment_method",
                FinancialTransaction.PaymentMethod.PIX,
            ),
            paid_at=data.get("paid_at"),
            amount=Decimal(str(current.amount)),
            actor=actor,
        )
    return current


@transaction.atomic
def update_financial_transaction(
    *,
    actor,
    financial_transaction,
    validated_data: dict,
    organization=None,
):
    current = FinancialTransaction.objects.select_for_update(of=("self",)).select_related(
        "organization",
        "patient",
        "appointment",
    ).get(pk=financial_transaction.pk)
    membership = _resolve_membership(
        actor=actor,
        organization=organization,
        current=current,
    )
    if current.organization_id != membership.organization_id:
        raise FinancialOwnershipError("Esta transação pertence a outra organização.")
    data = dict(validated_data)
    patient = data.get("patient", current.patient)
    appointment = data.get("appointment", current.appointment)
    therapist = _resolve_therapist(
        membership=membership,
        patient=patient,
        appointment=appointment,
        current=current,
    )
    _validate_relationships(
        membership=membership,
        therapist=therapist,
        patient=patient,
        appointment=appointment,
    )
    target_status = data.pop("payment_status", current.payment_status)
    for protected in (
        "organization",
        "therapist",
        "source",
        "subscription",
        "paid_amount",
    ):
        data.pop(protected, None)
    if therapist.pk != current.therapist_id:
        data["therapist"] = therapist
    for field, value in data.items():
        setattr(current, field, value)
    current.full_clean()
    current.save(update_fields=[*data.keys(), "updated_at"] if data else ["updated_at"])
    if target_status != current.payment_status:
        if target_status == FinancialTransaction.PaymentStatus.PAID:
            from apps.finances.services.payments import register_payment

            return register_payment(
                financial_transaction=current,
                payment_method=current.payment_method,
                paid_at=current.paid_at,
                actor=actor,
            )
        if target_status == FinancialTransaction.PaymentStatus.CANCELLED:
            from apps.finances.services.cancellations import cancel_transaction

            return cancel_transaction(financial_transaction=current)
        if target_status == FinancialTransaction.PaymentStatus.REFUNDED:
            from apps.finances.services.refunds import refund_transaction

            return refund_transaction(financial_transaction=current)
        raise InvalidPaymentTransitionError(
            {"payment_status": "Use a ação financeira apropriada para alterar o status."}
        )
    return current


@transaction.atomic
def delete_financial_transaction(*, actor, financial_transaction, organization=None) -> None:
    current = FinancialTransaction.objects.select_for_update().select_related(
        "organization"
    ).get(pk=financial_transaction.pk)
    membership = _resolve_membership(
        actor=actor,
        organization=organization,
        current=current,
    )
    if current.organization_id != membership.organization_id:
        raise FinancialOwnershipError("Esta transação pertence a outra organização.")
    if FiscalDocument.objects.filter(transaction=current).exists():
        raise InvalidPaymentTransitionError(
            "Esta cobrança tem documento fiscal registrado. Desfaça o registro antes de excluir."
        )
    current.delete()
