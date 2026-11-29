"""Painel de indicadores da clínica: o mês escolhido comparado ao anterior.

Indicadores:
- sessões realizadas, taxa de faltas e de cancelamento;
- ocupação da agenda: minutos marcados sobre os minutos de expediente
  (``WorkingHours``); sem expediente cadastrado, fica sem valor;
- pacientes atendidos, novos e retenção (atendidos no mês anterior que voltaram);
- receita recebida, ticket médio e valor vencido (só com ``finances.view``);
- tabela por profissional e tendência dos últimos 6 meses.

Recorte: terapeuta vê só os próprios números; dono, admin e financeiro, a
organização inteira. Consultas agregadas por mês (sem N+1).
"""

from __future__ import annotations

from calendar import monthrange
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.db.models import Count, Q, Sum
from django.utils import timezone

from apps.finances.models import FinancialTransaction
from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import has_capability
from apps.scheduling.models import Appointment
from apps.users.models import WorkingHours

S = Appointment.Status
BOOKED = (S.COMPLETED, S.MISSED, S.SCHEDULED, S.CONFIRMED)
TREND_MONTHS = 6


@dataclass(frozen=True)
class Scope:
    organization: Any
    therapist_ids: list[int] | None  # None = organização inteira
    can_finance: bool


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    return date(year, month, 1), date(year, month, monthrange(year, month)[1])


def _shift(year: int, month: int, delta: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) + delta
    return index // 12, index % 12 + 1


def parse_month(value: str | None) -> tuple[int, int]:
    today = timezone.localdate()
    if not value:
        return today.year, today.month
    try:
        year, month = (int(part) for part in value.split("-"))
    except ValueError as exc:
        raise ValueError("month") from exc
    if not 1 <= month <= 12 or not 2015 <= year <= today.year + 1:
        raise ValueError("month")
    return year, month


def _rate(part: int, whole: int) -> float | None:
    return round(part * 100 / whole, 1) if whole else None


def _appointments(scope: Scope, start: date, end: date):
    queryset = Appointment.objects.filter(organization=scope.organization, start_time__date__range=(start, end))
    if scope.therapist_ids is not None:
        queryset = queryset.filter(therapist_id__in=scope.therapist_ids)
    return queryset


def _available_minutes(therapist_ids: list[int], start: date, end: date) -> dict[int, int]:
    """Minutos de expediente por profissional entre ``start`` e ``end``."""

    per_weekday: dict[int, dict[int, int]] = {}
    for item in WorkingHours.objects.filter(therapist_id__in=therapist_ids, is_active=True):
        minutes = (item.end_time.hour * 60 + item.end_time.minute) - (item.start_time.hour * 60 + item.start_time.minute)
        if minutes > 0:
            per_weekday.setdefault(item.therapist_id, {})[item.weekday] = minutes
    totals: dict[int, int] = {}
    day = start
    while day <= end:
        for therapist_id, weekdays in per_weekday.items():
            totals[therapist_id] = totals.get(therapist_id, 0) + weekdays.get(day.weekday(), 0)
        day += timedelta(days=1)
    return totals


def _month_metrics(scope: Scope, year: int, month: int, *, today: date) -> dict[str, Any]:
    start, end = _month_bounds(year, month)
    rows = list(
        _appointments(scope, start, end)
        .values("therapist_id", "status")
        .annotate(count=Count("id"), minutes=Sum("duration_minutes"))
    )
    by_therapist: dict[int, dict[str, int]] = {}
    for row in rows:
        bucket = by_therapist.setdefault(row["therapist_id"], {"minutes_booked": 0})
        bucket[row["status"]] = bucket.get(row["status"], 0) + row["count"]
        if row["status"] in BOOKED:
            bucket["minutes_booked"] += row["minutes"] or 0

    def totals(bucket: dict[str, int]) -> dict[str, Any]:
        done, missed, cancelled = bucket.get(S.COMPLETED, 0), bucket.get(S.MISSED, 0), bucket.get(S.CANCELLED, 0)
        return {
            "sessions_done": done,
            "sessions_missed": missed,
            "sessions_cancelled": cancelled,
            "miss_rate": _rate(missed, done + missed),
            "cancellation_rate": _rate(cancelled, done + missed + cancelled),
            "minutes_booked": bucket["minutes_booked"],
        }

    therapist_ids = scope.therapist_ids if scope.therapist_ids is not None else list(by_therapist)
    available = _available_minutes(therapist_ids, start, end)
    summary_bucket: dict[str, int] = {"minutes_booked": 0}
    for bucket in by_therapist.values():
        for key, value in bucket.items():
            summary_bucket[key] = summary_bucket.get(key, 0) + value
    summary = totals(summary_bucket)
    total_available = sum(available.get(therapist_id, 0) for therapist_id in by_therapist) or sum(available.values())
    summary["occupancy_rate"] = _rate(summary["minutes_booked"], total_available) if total_available else None

    # Pacientes: atendidos, novos (primeira sessão realizada no mês) e retenção.
    done_here = _appointments(scope, start, end).filter(status=S.COMPLETED)
    seen = set(done_here.values_list("patient_id", flat=True))
    prev_start, prev_end = _month_bounds(*_shift(year, month, -1))
    seen_before = set(
        _appointments(scope, prev_start, prev_end).filter(status=S.COMPLETED).values_list("patient_id", flat=True)
    )
    earlier = set(
        Appointment.objects.filter(
            organization=scope.organization, patient_id__in=seen, status=S.COMPLETED, start_time__date__lt=start
        ).values_list("patient_id", flat=True)
    )
    summary["patients_seen"] = len(seen)
    summary["new_patients"] = len(seen - earlier)
    summary["retention_rate"] = _rate(len(seen_before & seen), len(seen_before))

    finance_by_therapist: dict[int, Decimal] = {}
    if scope.can_finance:
        income = FinancialTransaction.objects.filter(
            organization=scope.organization, transaction_type=FinancialTransaction.TransactionType.INCOME
        )
        if scope.therapist_ids is not None:
            income = income.filter(therapist_id__in=scope.therapist_ids)
        paid = income.filter(paid_at__date__range=(start, end), paid_amount__gt=0)
        for row in paid.values("therapist_id").annotate(total=Sum("paid_amount"), count=Count("id")):
            finance_by_therapist[row["therapist_id"]] = row["total"] or Decimal("0")
        revenue = sum(finance_by_therapist.values(), Decimal("0"))
        payments = paid.count()
        overdue = income.filter(
            due_date__range=(start, min(end, today - timedelta(days=1))),
            payment_status__in=[FinancialTransaction.PaymentStatus.PENDING, FinancialTransaction.PaymentStatus.PARTIAL],
        ).aggregate(amount=Sum("amount"), paid=Sum("paid_amount"))
        summary["revenue"] = str(revenue.quantize(Decimal("0.01")))
        summary["average_ticket"] = str((revenue / payments).quantize(Decimal("0.01"))) if payments else None
        summary["overdue_amount"] = str(
            ((overdue["amount"] or Decimal("0")) - (overdue["paid"] or Decimal("0"))).quantize(Decimal("0.01"))
        )

    therapists = []
    for therapist_id, bucket in by_therapist.items():
        item = totals(bucket)
        minutes = available.get(therapist_id, 0)
        item["therapist_id"] = therapist_id
        item["occupancy_rate"] = _rate(item["minutes_booked"], minutes) if minutes else None
        if scope.can_finance:
            item["revenue"] = str(finance_by_therapist.get(therapist_id, Decimal("0")).quantize(Decimal("0.01")))
        therapists.append(item)
    summary["therapists"] = therapists
    summary["is_partial"] = start <= today <= end
    return summary


def _scope(*, user, organization) -> Scope:
    membership = OrganizationMembership.objects.filter(
        organization=organization, user=user, status=OrganizationMembership.Status.ACTIVE
    ).first()
    if membership is None:
        return Scope(organization=organization, therapist_ids=[], can_finance=False)
    own_only = membership.role == OrganizationMembership.Role.THERAPIST
    return Scope(
        organization=organization,
        therapist_ids=[user.pk] if own_only else None,
        can_finance=has_capability(membership, "finances.view"),
    )


def _delta(current: Any, previous: Any) -> float | None:
    if current is None or previous is None:
        return None
    try:
        return round(float(current) - float(previous), 1)
    except (TypeError, ValueError):
        return None


COMPARED = (
    "sessions_done",
    "miss_rate",
    "cancellation_rate",
    "occupancy_rate",
    "patients_seen",
    "new_patients",
    "retention_rate",
    "revenue",
    "average_ticket",
    "overdue_amount",
)


def indicators_report(user, params, *, organization) -> dict[str, Any]:
    from apps.users.models import User

    year, month = parse_month(params.get("month"))
    today = timezone.localdate()
    scope = _scope(user=user, organization=organization)
    current = _month_metrics(scope, year, month, today=today)
    previous = _month_metrics(scope, *_shift(year, month, -1), today=today)

    names = dict(
        User.objects.filter(pk__in=[item["therapist_id"] for item in current["therapists"]]).values_list("pk", "full_name")
    )
    for item in current["therapists"]:
        item["therapist"] = names.get(item["therapist_id"], "")
    current["therapists"].sort(key=lambda item: (-item["sessions_done"], item["therapist"]))

    trend = []
    for offset in range(TREND_MONTHS - 1, -1, -1):
        trend_year, trend_month = _shift(year, month, -offset)
        metrics = current if offset == 0 else _month_metrics(scope, trend_year, trend_month, today=today)
        trend.append(
            {
                "month": f"{trend_year}-{trend_month:02d}",
                "sessions_done": metrics["sessions_done"],
                "miss_rate": metrics["miss_rate"],
                "occupancy_rate": metrics["occupancy_rate"],
                "revenue": metrics.get("revenue"),
            }
        )

    return {
        "month": f"{year}-{month:02d}",
        "is_partial": current["is_partial"],
        "scope": "own" if scope.therapist_ids is not None else "organization",
        "can_finance": scope.can_finance,
        "has_working_hours": current["occupancy_rate"] is not None or bool(
            WorkingHours.objects.filter(
                therapist_id__in=scope.therapist_ids or [item["therapist_id"] for item in current["therapists"]],
                is_active=True,
            ).exists()
        ),
        "kpis": {key: current.get(key) for key in COMPARED},
        "previous": {key: previous.get(key) for key in COMPARED},
        "deltas": {key: _delta(current.get(key), previous.get(key)) for key in COMPARED},
        "therapists": current["therapists"],
        "trend": trend,
    }
