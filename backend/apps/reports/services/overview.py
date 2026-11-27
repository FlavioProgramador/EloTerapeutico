"""Visão geral do painel: séries diárias, pendências e atividade recente.

Uma única consulta agregada substitui várias chamadas do frontend. Cada seção só
aparece quando o papel do membro tem a capacidade correspondente, e o terapeuta
vê apenas os próprios atendimentos e cobranças.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.finances.models import FinancialTransaction
from apps.finances.selectors import transactions_accessible_to
from apps.forms.models import FormSubmission
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import has_capability
from apps.scheduling.models import Appointment

ALLOWED_DAYS = (7, 30, 90, 365)
DEFAULT_DAYS = 30
ACTIVITY_LIMIT = 8
ACTIVITY_WINDOW_DAYS = 7

OPEN_STATUSES = (
    FinancialTransaction.PaymentStatus.PENDING,
    FinancialTransaction.PaymentStatus.PARTIAL,
)
RECEIVED_STATUSES = (
    FinancialTransaction.PaymentStatus.PAID,
    FinancialTransaction.PaymentStatus.PARTIAL,
)
MARKED_STATUSES = (
    Appointment.Status.SCHEDULED,
    Appointment.Status.CONFIRMED,
    Appointment.Status.COMPLETED,
    Appointment.Status.MISSED,
)


def parse_days(value: str | None) -> int:
    try:
        days = int(value or DEFAULT_DAYS)
    except (TypeError, ValueError):
        return DEFAULT_DAYS
    return days if days in ALLOWED_DAYS else DEFAULT_DAYS


def _money(value: Decimal | int | None) -> str:
    return str((Decimal(value or 0)).quantize(Decimal("0.01")))


def _local_date(value: datetime) -> date:
    return timezone.localtime(value).date() if timezone.is_aware(value) else value.date()


def _scoped_appointments(*, user, organization, membership):
    queryset = Appointment.objects.filter(organization=organization)
    if membership.role == OrganizationMembership.Role.THERAPIST:
        queryset = queryset.filter(therapist=user)
    return queryset


def _scoped_submissions(*, user, organization, membership):
    queryset = FormSubmission.objects.filter(organization=organization)
    if membership.role == OrganizationMembership.Role.THERAPIST:
        queryset = queryset.filter(Q(professional=user) | Q(owner=user))
    return queryset


def _agenda_section(*, user, organization, membership, first_day, today) -> dict[str, Any]:
    appointments = _scoped_appointments(user=user, organization=organization, membership=membership)
    counts: dict[date, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    rows = (
        appointments.filter(start_time__date__range=(first_day, today))
        .annotate(day=TruncDate("start_time"))
        .values("day", "status")
        .annotate(total=Count("id"))
    )
    for row in rows:
        counts[row["day"]][row["status"]] += row["total"]

    daily = []
    current = first_day
    while current <= today:
        by_status = counts.get(current, {})
        done = by_status.get(Appointment.Status.COMPLETED, 0)
        missed = by_status.get(Appointment.Status.MISSED, 0) + by_status.get(Appointment.Status.CANCELLED, 0)
        marked = (
            done
            + missed
            + by_status.get(Appointment.Status.SCHEDULED, 0)
            + by_status.get(Appointment.Status.CONFIRMED, 0)
        )
        daily.append({"date": current.isoformat(), "done": done, "missed": missed, "marked": marked})
        current += timedelta(days=1)

    month_start = today.replace(day=1)
    next_month = (month_start + timedelta(days=32)).replace(day=1)
    month = appointments.filter(
        start_time__date__gte=month_start,
        start_time__date__lt=next_month,
        status__in=MARKED_STATUSES,
    ).aggregate(
        marked=Count("id"),
        done=Count("id", filter=Q(status=Appointment.Status.COMPLETED)),
    )

    today_rows = appointments.filter(start_time__date=today).exclude(
        status__in=(Appointment.Status.CANCELLED, Appointment.Status.RESCHEDULED)
    )
    today_summary = today_rows.aggregate(
        total=Count("id"),
        online=Count("id", filter=Q(modality=Appointment.Modality.ONLINE)),
    )

    tomorrow = today + timedelta(days=1)
    # Quem pediu para remarcar ou avisou que não vai já respondeu: aparece em
    # "pedidos dos pacientes", não em "sem confirmação".
    unconfirmed = (
        appointments.filter(start_time__date=tomorrow, status=Appointment.Status.SCHEDULED)
        .exclude(
            patient_response__in=(
                Appointment.PatientResponse.CANCEL_REQUESTED,
                Appointment.PatientResponse.RESCHEDULE_REQUESTED,
            )
        )
        .select_related("patient")
        .order_by("start_time")
    )
    requests = (
        appointments.filter(
            start_time__gte=timezone.now(),
            start_time__date__lte=today + timedelta(days=14),
            status__in=(Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED),
            patient_response__in=(
                Appointment.PatientResponse.CANCEL_REQUESTED,
                Appointment.PatientResponse.RESCHEDULE_REQUESTED,
            ),
        )
        .select_related("patient")
        .order_by("start_time")
    )
    request_items = [
        {
            "id": appointment.pk,
            "patient": appointment.patient.full_name if appointment.patient_id else "",
            "start_time": timezone.localtime(appointment.start_time).isoformat(),
            "response": appointment.patient_response,
            "note": appointment.patient_response_note,
            "answered_at": (
                timezone.localtime(appointment.patient_response_at).isoformat()
                if appointment.patient_response_at
                else None
            ),
        }
        for appointment in requests[:6]
    ]
    unconfirmed_items = [
        {
            "id": appointment.pk,
            "patient": appointment.patient.full_name if appointment.patient_id else "",
            "start_time": timezone.localtime(appointment.start_time).isoformat(),
        }
        for appointment in unconfirmed[:3]
    ]
    return {
        "daily": daily,
        "month": {"marked": month["marked"] or 0, "done": month["done"] or 0},
        "today": {"total": today_summary["total"] or 0, "online": today_summary["online"] or 0},
        "tomorrow_unconfirmed": {"count": unconfirmed.count(), "items": unconfirmed_items},
        "patient_requests": {"count": requests.count(), "items": request_items},
    }


def _finances_section(*, user, organization, membership, first_day, today) -> dict[str, Any]:
    income = transactions_accessible_to(user, organization=organization, membership=membership).filter(
        transaction_type=FinancialTransaction.TransactionType.INCOME
    )

    received: dict[date, Decimal] = defaultdict(Decimal)
    paid_rows = income.filter(
        payment_status__in=RECEIVED_STATUSES,
        paid_at__date__range=(first_day, today),
    ).values("paid_at", "amount", "paid_amount", "payment_status")
    for row in paid_rows:
        value = row["paid_amount"] if row["paid_amount"] else row["amount"]
        received[_local_date(row["paid_at"])] += value

    # Saldo em aberto dia a dia: cada cobrança entra no dia em que foi criada e sai
    # no dia em que foi paga. Uma varredura evita uma consulta por dia.
    opened: dict[date, Decimal] = defaultdict(Decimal)
    closed: dict[date, Decimal] = defaultdict(Decimal)
    balance_rows = (
        income.exclude(
            payment_status__in=(
                FinancialTransaction.PaymentStatus.CANCELLED,
                FinancialTransaction.PaymentStatus.REFUNDED,
            )
        )
        .filter(created_at__date__lte=today)
        .filter(Q(paid_at__isnull=True) | Q(paid_at__date__gte=first_day))
        .values("created_at", "paid_at", "amount", "paid_amount", "payment_status")
    )
    starting_balance = Decimal("0")
    for row in balance_rows:
        created = _local_date(row["created_at"])
        if row["payment_status"] == FinancialTransaction.PaymentStatus.PAID:
            open_amount = row["amount"]
            paid_day = _local_date(row["paid_at"])
        else:
            open_amount = max(row["amount"] - (row["paid_amount"] or Decimal("0")), Decimal("0"))
            paid_day = None
        if created < first_day:
            starting_balance += open_amount
        else:
            opened[created] += open_amount
        if paid_day is not None:
            closed[max(paid_day, first_day)] += open_amount

    daily = []
    balance = starting_balance
    current = first_day
    while current <= today:
        balance += opened.get(current, Decimal("0")) - closed.get(current, Decimal("0"))
        daily.append(
            {
                "date": current.isoformat(),
                "income": _money(received.get(current)),
                "pending": _money(max(balance, Decimal("0"))),
            }
        )
        current += timedelta(days=1)

    month_start = today.replace(day=1)
    labels = dict(FinancialTransaction.PaymentMethod.choices)
    methods = (
        income.filter(payment_status__in=RECEIVED_STATUSES, paid_at__date__range=(month_start, today))
        .values("payment_method")
        .annotate(total=Sum("amount"), count=Count("id"))
        .order_by("-total")
    )
    payment_methods = [
        {
            "method": row["payment_method"],
            "label": labels.get(row["payment_method"], row["payment_method"]),
            "amount": _money(row["total"]),
            "count": row["count"],
        }
        for row in methods
    ]

    overdue_rows = income.filter(payment_status__in=OPEN_STATUSES, due_date__lt=today).values("amount", "paid_amount")
    overdue_amount = sum(
        (max(row["amount"] - (row["paid_amount"] or Decimal("0")), Decimal("0")) for row in overdue_rows),
        Decimal("0"),
    )
    return {
        "daily": daily,
        "payment_methods": payment_methods,
        "overdue": {"count": len(overdue_rows), "amount": _money(overdue_amount)},
    }


def _activity(*, user, organization, membership, today, can_schedule, can_finance, can_forms):
    since = timezone.now() - timedelta(days=ACTIVITY_WINDOW_DAYS)
    items: list[dict[str, Any]] = []

    if can_finance:
        labels = dict(FinancialTransaction.PaymentMethod.choices)
        payments = (
            transactions_accessible_to(user, organization=organization, membership=membership)
            .filter(
                transaction_type=FinancialTransaction.TransactionType.INCOME,
                payment_status__in=RECEIVED_STATUSES,
                paid_at__gte=since,
            )
            .order_by("-paid_at")[:ACTIVITY_LIMIT]
        )
        for payment in payments:
            items.append(
                {
                    "kind": "payment",
                    "area": "finances",
                    "status": payment.payment_status,
                    "subject": payment.patient.full_name if payment.patient_id else payment.description,
                    "detail": labels.get(payment.payment_method, ""),
                    "amount": _money(payment.paid_amount or payment.amount),
                    "at": payment.paid_at.isoformat(),
                }
            )

    if can_schedule:
        appointments = (
            _scoped_appointments(user=user, organization=organization, membership=membership)
            .filter(
                updated_at__gte=since,
                start_time__date__lte=today,
                status__in=(
                    Appointment.Status.COMPLETED,
                    Appointment.Status.MISSED,
                    Appointment.Status.CANCELLED,
                ),
            )
            .select_related("patient")
            .order_by("-updated_at")[:ACTIVITY_LIMIT]
        )
        for appointment in appointments:
            items.append(
                {
                    "kind": "appointment",
                    "area": "scheduling",
                    "status": appointment.status,
                    "subject": appointment.patient.full_name if appointment.patient_id else "",
                    "detail": timezone.localtime(appointment.start_time).isoformat(),
                    "amount": None,
                    "at": appointment.updated_at.isoformat(),
                }
            )

    if can_forms:
        submissions = (
            _scoped_submissions(user=user, organization=organization, membership=membership)
            .filter(submitted_at__gte=since)
            .select_related("patient", "form")
            .order_by("-submitted_at")[:ACTIVITY_LIMIT]
        )
        for submission in submissions:
            items.append(
                {
                    "kind": "form",
                    "area": "forms",
                    "status": submission.status,
                    "subject": submission.patient.full_name if submission.patient_id else "",
                    "detail": submission.form.name,
                    "amount": None,
                    "at": submission.submitted_at.isoformat(),
                }
            )

    items.sort(key=lambda item: item["at"], reverse=True)
    return items[:ACTIVITY_LIMIT]


def _plan_section(*, user) -> dict[str, Any] | None:
    from apps.billing.services.entitlements import get_entitlement
    from apps.billing.services.features import get_plan_limits
    from apps.patients.models import Patient

    entitlement = get_entitlement(user)
    subscription = getattr(entitlement, "subscription", None)
    if not entitlement.allowed or subscription is None:
        return None
    return {
        "name": subscription.plan.name,
        "patients": Patient.objects.filter(therapist=user).count(),
        "max_patients": get_plan_limits(user).get("max_patients"),
    }


def overview_report(user, params, *, organization, membership) -> dict[str, Any]:
    days = parse_days(params.get("days"))
    today = timezone.localdate()
    start = today - timedelta(days=days - 1)
    prior_start = start - timedelta(days=days)

    can_schedule = has_capability(membership, "scheduling.view")
    can_finance = has_capability(membership, "finances.view")
    can_forms = has_capability(membership, "forms.view")

    context = {"user": user, "organization": organization, "membership": membership}
    return {
        "period": {
            "days": days,
            "start": start.isoformat(),
            "end": today.isoformat(),
            "prior_start": prior_start.isoformat(),
            "prior_end": (start - timedelta(days=1)).isoformat(),
        },
        "agenda": _agenda_section(**context, first_day=prior_start, today=today) if can_schedule else None,
        "finances": _finances_section(**context, first_day=prior_start, today=today) if can_finance else None,
        "activity": _activity(
            **context,
            today=today,
            can_schedule=can_schedule,
            can_finance=can_finance,
            can_forms=can_forms,
        ),
        "plan": _plan_section(user=user)
        if membership.role in (OrganizationMembership.Role.OWNER, OrganizationMembership.Role.THERAPIST)
        else None,
    }


__all__ = ["ALLOWED_DAYS", "overview_report", "parse_days"]
