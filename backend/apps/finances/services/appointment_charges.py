"""Geração idempotente de cobranças relacionadas a scheduling."""

from __future__ import annotations

from dataclasses import dataclass

from django.db import IntegrityError, transaction

from apps.finances.exceptions import IneligibleAppointmentChargeError
from apps.finances.integrations.scheduling import (
    eligible_appointments_for_charge,
    package_financial_payload,
)
from apps.finances.models import FinancialTransaction
from apps.finances.selectors import transaction_for_appointment
from apps.finances.services.cancellations import cancel_transaction


@dataclass(frozen=True)
class AppointmentChargeResult:
    created: list[int]
    skipped: list[int]

    @property
    def created_count(self) -> int:
        return len(self.created)

    def as_dict(self) -> dict:
        return {
            "created": self.created,
            "skipped": self.skipped,
            "created_count": self.created_count,
        }


@transaction.atomic
def generate_appointment_charges(
    *,
    actor,
    appointment_ids,
    due_date,
    organization=None,
    membership=None,
    value_source="session",
    payment_link="",
    notes="",
):
    """Cria uma cobrança por sessão, sem duplicar sessões já cobradas.

    Só entram sessões que ``actor`` alcança no financeiro da clínica; uma fora do
    alcance recusa o lote inteiro.

    ``value_source="patient"`` usa o valor de referência da ficha do paciente em
    vez do valor gravado na sessão.
    """
    normalized_ids = [int(value) for value in appointment_ids]
    if not normalized_ids or len(normalized_ids) != len(set(normalized_ids)):
        raise IneligibleAppointmentChargeError(
            "Selecione sessões válidas e sem duplicidade."
        )
    appointments = list(
        eligible_appointments_for_charge(
            actor=actor,
            appointment_ids=normalized_ids,
            organization=organization,
            membership=membership,
            for_update=True,
        )
    )
    if len(appointments) != len(normalized_ids):
        raise IneligibleAppointmentChargeError(
            "Uma ou mais sessões não pertencem à organização ou não são elegíveis."
        )
    created: list[int] = []
    skipped: list[int] = []
    for appointment in appointments:
        if transaction_for_appointment(appointment=appointment):
            skipped.append(appointment.pk)
            continue
        if value_source == "patient":
            amount = appointment.patient.session_value
            missing_value_message = (
                f"O paciente {appointment.patient.full_name} não tem valor de sessão na ficha."
            )
        else:
            amount = appointment.session_value
            missing_value_message = f"A sessão {appointment.pk} não possui valor configurado."
        if not amount or amount <= 0:
            raise IneligibleAppointmentChargeError(missing_value_message)
        description = f"Sessão de {appointment.start_time:%d/%m/%Y}"
        if notes:
            description = f"{description} — {notes}"
        try:
            with transaction.atomic():
                charge = FinancialTransaction.objects.create(
                    organization=appointment.organization,
                    therapist=appointment.therapist,
                    patient=appointment.patient,
                    appointment=appointment,
                    transaction_type=FinancialTransaction.TransactionType.INCOME,
                    category=FinancialTransaction.Category.SESSION,
                    source=FinancialTransaction.Source.APPOINTMENT,
                    amount=amount,
                    due_date=due_date,
                    description=description,
                    payment_link=payment_link or "",
                )
        except IntegrityError:
            skipped.append(appointment.pk)
        else:
            created.append(charge.pk)
    return AppointmentChargeResult(created=created, skipped=skipped)


@transaction.atomic
def create_transaction_for_appointment(*, appointment):
    charge, _ = FinancialTransaction.objects.get_or_create(
        organization=appointment.organization,
        appointment=appointment,
        source=FinancialTransaction.Source.APPOINTMENT,
        defaults={
            "therapist": appointment.therapist,
            "patient": appointment.patient,
            "transaction_type": FinancialTransaction.TransactionType.INCOME,
            "category": FinancialTransaction.Category.SESSION,
            "amount": appointment.session_value,
            "payment_method": FinancialTransaction.PaymentMethod.OTHER,
            "payment_status": FinancialTransaction.PaymentStatus.PENDING,
            "due_date": appointment.start_time.date(),
            "description": f"Consulta de {appointment.patient.display_name}",
        },
    )
    return charge


def cancel_transaction_for_appointment(*, appointment):
    charge = transaction_for_appointment(appointment=appointment)
    if charge and charge.can_cancel():
        return cancel_transaction(financial_transaction=charge)
    return charge


@transaction.atomic
def create_transaction_for_package(*, package):
    payload = package_financial_payload(package=package)
    return FinancialTransaction.objects.create(
        **payload,
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SUBSCRIPTION,
        payment_status=FinancialTransaction.PaymentStatus.PENDING,
    )


def _policy_amount(session_value, percent: int):
    from decimal import ROUND_HALF_UP, Decimal

    return (Decimal(session_value or 0) * Decimal(percent) / Decimal(100)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )


@transaction.atomic
def apply_attendance_policy_for_appointment(*, appointment, event: str):
    """Ajusta a cobrança da sessão conforme a política de faltas e cancelamentos.

    ``event`` é ``"missed"`` (falta sem aviso) ou ``"cancelled"``. A política vem
    das Configurações do terapeuta da sessão. Sessões de pacote seguem o pacote,
    e cobranças já pagas ou parcialmente pagas nunca são alteradas.
    """

    from datetime import timedelta

    from django.utils import timezone

    from apps.users.models import PracticeSettings

    if appointment.package_id:
        if event == "cancelled":
            return cancel_transaction_for_appointment(appointment=appointment)
        return transaction_for_appointment(appointment=appointment)

    practice = PracticeSettings.objects.filter(user_id=appointment.therapist_id).first()
    if event == "missed":
        charge_it = practice.charge_no_show if practice else True
        percent = practice.no_show_fee_percent if practice else 100
        label = "Falta"
    elif event == "cancelled":
        notice = timedelta(hours=practice.cancellation_notice_hours) if practice else timedelta(0)
        is_late = appointment.start_time - timezone.now() < notice
        charge_it = bool(practice and practice.charge_late_cancellation and is_late)
        percent = practice.late_cancellation_fee_percent if practice else 0
        label = "Cancelamento tardio"
    else:
        raise ValueError(f"Evento de política desconhecido: {event}")

    amount = _policy_amount(appointment.session_value, percent)
    if not charge_it or amount <= 0:
        return cancel_transaction_for_appointment(appointment=appointment)

    charge = transaction_for_appointment(appointment=appointment)
    if charge is None:
        charge = create_transaction_for_appointment(appointment=appointment)
    if charge.payment_status != FinancialTransaction.PaymentStatus.PENDING or charge.paid_amount:
        return charge
    description = f"{label} — sessão de {appointment.start_time:%d/%m/%Y}"
    if percent < 100:
        description = f"{description} ({percent}%)"
    charge.amount = amount
    charge.description = description[:255]
    charge.save(update_fields=["amount", "description", "updated_at"])
    return charge
