"""Casos de uso de mensalidades recorrentes de pacientes."""

from __future__ import annotations

from django.db import transaction
from django.db.models import F, OuterRef, Subquery

from apps.finances.exceptions import (
    FinancialOwnershipError,
    InvalidSubscriptionStatusError,
)
from apps.finances.models import FinancialTransaction, MonthlySubscription
from apps.finances.services.responsibility import resolve_therapist
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import ALL, OWN, is_limited, scope_q
from apps.patients.models import Patient

LIVE_STATUSES = (MonthlySubscription.Status.ACTIVE, MonthlySubscription.Status.PAUSED)


def follow_patient_therapist(**scope) -> int:
    """Passa a mensalidade em andamento para o terapeuta atual do paciente.

    As cobranças já emitidas continuam com quem atendia na época. ``scope`` filtra as
    mensalidades; sem filtro, acerta todas.
    """

    return (
        MonthlySubscription.objects.filter(status__in=LIVE_STATUSES, **scope)
        .exclude(therapist_id=F("patient__therapist_id"))
        .update(therapist_id=Subquery(Patient.objects.filter(pk=OuterRef("patient_id")).values("therapist_id")[:1]))
    )


def _ensure_finance_access(*, actor, organization, current=None):
    membership = OrganizationMembership.objects.filter(
        scope_q("finances", ALL, OWN),
        organization=organization,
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
        raise FinancialOwnershipError("A mensalidade pertence a outro profissional.")
    return membership


def _resolve_therapist(*, membership, patient, current=None):
    """Mesma regra dos lançamentos. A edição não troca o profissional: ele acompanha o do paciente."""

    therapist = resolve_therapist(membership=membership, patient=patient)
    if current is not None and current.therapist_id != therapist.pk:
        raise FinancialOwnershipError(
            "A mensalidade não pertence ao profissional responsável pelo paciente."
        )
    if patient.therapist_id != therapist.pk:
        raise FinancialOwnershipError(
            {"patient": "Este paciente não pertence ao profissional informado."}
        )
    return therapist


def subscription_charge(*, subscription, due_date):
    """Cobrança da mensalidade para um vencimento. Idempotente: uma por mensalidade e vencimento."""

    return FinancialTransaction.objects.get_or_create(
        organization=subscription.organization,
        subscription=subscription,
        due_date=due_date,
        defaults={
            "therapist": subscription.therapist,
            "patient": subscription.patient,
            "transaction_type": FinancialTransaction.TransactionType.INCOME,
            "category": FinancialTransaction.Category.SUBSCRIPTION,
            "source": FinancialTransaction.Source.SUBSCRIPTION,
            "amount": subscription.monthly_amount,
            "payment_method": subscription.preferred_payment_method,
            "payment_link": subscription.payment_link,
            "description": f"Mensalidade - {subscription.patient.full_name}",
        },
    )


def create_first_subscription_charge(*, subscription):
    if not subscription.first_due_date:
        return None
    charge, _ = subscription_charge(subscription=subscription, due_date=subscription.first_due_date)
    return charge


@transaction.atomic
def create_monthly_subscription(*, actor, validated_data: dict, organization=None):
    data = dict(validated_data)
    patient = data["patient"]
    organization = organization or patient.organization
    membership = _ensure_finance_access(actor=actor, organization=organization)
    if patient.organization_id != organization.pk:
        raise FinancialOwnershipError(
            {"patient": "Este paciente pertence a outra organização."}
        )
    therapist = _resolve_therapist(membership=membership, patient=patient)
    data.pop("organization", None)
    data["organization"] = organization
    data["therapist"] = therapist
    probe = MonthlySubscription(**data)
    if not probe.next_billing_date:
        probe.next_billing_date = probe.first_due_date or probe.default_first_due_date()
    probe.full_clean()
    probe.save()
    create_first_subscription_charge(subscription=probe)
    return probe


@transaction.atomic
def update_monthly_subscription(
    *,
    actor,
    monthly_subscription,
    validated_data: dict,
    organization=None,
):
    follow_patient_therapist(pk=monthly_subscription.pk)
    current = MonthlySubscription.objects.select_for_update().select_related(
        "organization",
        "patient",
    ).get(pk=monthly_subscription.pk)
    organization = organization or current.organization
    membership = _ensure_finance_access(
        actor=actor,
        organization=organization,
        current=current,
    )
    if current.organization_id != organization.pk:
        raise FinancialOwnershipError("A mensalidade pertence a outra organização.")
    data = dict(validated_data)
    patient = data.get("patient", current.patient)
    if patient.organization_id != organization.pk:
        raise FinancialOwnershipError(
            {"patient": "Este paciente pertence a outra organização."}
        )
    _resolve_therapist(membership=membership, patient=patient, current=current)
    data.pop("organization", None)
    data.pop("therapist", None)
    for field, value in data.items():
        setattr(current, field, value)
    current.full_clean()
    current.save(update_fields=[*data.keys(), "updated_at"] if data else ["updated_at"])
    return current


@transaction.atomic
def change_monthly_subscription_status(
    *,
    actor,
    monthly_subscription,
    target_status: str,
    organization=None,
):
    follow_patient_therapist(pk=monthly_subscription.pk)
    current = MonthlySubscription.objects.select_for_update().select_related(
        "organization",
        "patient",
    ).get(pk=monthly_subscription.pk)
    organization = organization or current.organization
    membership = _ensure_finance_access(
        actor=actor,
        organization=organization,
        current=current,
    )
    if current.organization_id != organization.pk:
        raise FinancialOwnershipError("A mensalidade pertence a outra organização.")
    _resolve_therapist(membership=membership, patient=current.patient, current=current)
    allowed = {value for value, _ in MonthlySubscription.Status.choices}
    if target_status not in allowed:
        raise InvalidSubscriptionStatusError("Status de mensalidade inválido.")
    current.status = target_status
    current.save(update_fields=["status", "updated_at"])
    return current


@transaction.atomic
def advance_next_billing_date(*, monthly_subscription):
    current = MonthlySubscription.objects.select_for_update().get(
        pk=monthly_subscription.pk
    )
    current.next_billing_date = current.next_billing_date_after()
    current.save(update_fields=["next_billing_date", "updated_at"])
    return current
