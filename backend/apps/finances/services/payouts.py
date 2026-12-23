"""Repasses: escolha da regra, rascunhos, confirmação e reabertura.

Nada é pago pelo Elo. Confirmar um fechamento só cria a despesa em Contas a pagar.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils import timezone

from apps.billing.services.features import plan_lacks_feature
from apps.finances.models import (
    ExpenseCategory,
    FinancialTransaction,
    PayoutClosing,
    PayoutItem,
    PayoutKind,
    PayoutRule,
    PayoutSettings,
)
from apps.finances.selectors.payouts import organization_tz, unclosed_sessions
from apps.finances.services.cancellations import cancel_transaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.organizations.permissions import owner_q
from apps.organizations.services.audit import audit_organization_action
from apps.patients.models import Patient

logger = logging.getLogger(__name__)
CENT = Decimal("0.01")
Status = FinancialTransaction.PaymentStatus
MONTH_NAMES = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()


def month_label(month: date) -> str:
    return f"{MONTH_NAMES[month.month - 1]} de {month.year}"


def _audit(*, organization, actor, operation: str, object_id, request=None) -> None:
    # Sem valores nem nomes: só o que aconteceu e em qual registro.
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=organization,
        request=request,
        metadata={"operation": operation, "object_id": object_id},
    )


# --- Regras ---------------------------------------------------------------------------


@dataclass
class RuleBook:
    """Regras da organização prontas para consulta, sem uma busca por sessão."""

    rules: dict[str, PayoutRule]
    insurances: dict[str, int]

    @classmethod
    def load(cls, organization) -> RuleBook:
        from apps.scheduling.models import HealthInsurance

        rules = PayoutRule.objects.filter(organization=organization).select_related(
            "therapist", "patient", "insurance", "service_type"
        )
        return cls(
            rules={rule.scope_key: rule for rule in rules},
            insurances={
                name.casefold(): pk
                for pk, name in HealthInsurance.objects.filter(organization=organization).values_list("pk", "name")
            },
        )

    def find(self, appointment) -> PayoutRule | None:
        """Paciente, convênio, tipo, profissional e padrão, nesta ordem.

        Dentro de cada nível, a regra de um profissional vence a de toda a equipe.
        """

        patient = appointment.patient
        insurance = 0
        if patient.payer_type == Patient.PayerType.INSURANCE:
            insurance = self.insurances.get((patient.insurance_name or "").casefold(), 0)
        targets = [(patient.pk, 0, 0), (0, insurance, 0), (0, 0, appointment.service_type_id or 0), (0, 0, 0)]
        for index, (p, i, s) in enumerate(targets):
            if index < 3 and not (p or i or s):
                continue
            for therapist in (appointment.therapist_id, 0):
                rule = self.rules.get(f"t{therapist}:p{p}:i{i}:s{s}")
                if rule is not None:
                    return rule
        return None


def rule_label(rule: PayoutRule) -> str:
    if rule.patient_id:
        target = "Paciente"
    elif rule.insurance is not None:
        target = rule.insurance.name
    elif rule.service_type is not None:
        target = rule.service_type.name
    else:
        target = ""
    who = rule.therapist.full_name if rule.therapist is not None else ""
    return (" · ".join(part for part in (target, who) if part) or "Padrão da clínica")[:160]


def payout_amount(rule: PayoutRule, base: Decimal) -> Decimal:
    if rule.kind == PayoutKind.FIXED:
        return rule.value
    return (base * rule.value / 100).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass
class MonthPreview:
    due: dict[int, list[tuple[Any, PayoutRule, Decimal]]] = field(default_factory=lambda: defaultdict(list))
    therapists: dict[int, Any] = field(default_factory=dict)
    without_rule: int = 0
    without_value: int = 0


def preview_month(*, organization, month: date, therapist=None) -> MonthPreview:
    """Sessões realizadas no mês que ainda não entraram em nenhum fechamento."""

    book = RuleBook.load(organization)
    preview = MonthPreview()
    for appointment in unclosed_sessions(organization=organization, month=month, therapist=therapist):
        rule = book.find(appointment)
        if rule is None:
            preview.without_rule += 1
            continue
        amount = payout_amount(rule, appointment.session_value)
        if amount <= 0:
            # Regra de 0% é uma escolha; percentual sobre sessão sem valor merece aviso.
            if rule.value > 0:
                preview.without_value += 1
            continue
        preview.due[appointment.therapist_id].append((appointment, rule, amount))
        preview.therapists[appointment.therapist_id] = appointment.therapist
    return preview


@transaction.atomic
def save_rule(*, actor, organization, data: dict[str, Any], rule: PayoutRule | None = None, request=None) -> PayoutRule:
    # Trava a organização: duas pessoas não criam a mesma regra ao mesmo tempo.
    Organization.objects.select_for_update().filter(pk=organization.pk).exists()
    created = rule is None
    rule = rule or PayoutRule(organization=organization)
    for name, value in data.items():
        setattr(rule, name, value)
    if rule.kind == PayoutKind.PERCENT and rule.value > 100:
        raise ValidationError({"value": "O percentual vai até 100."})
    if sum(bool(item) for item in (rule.patient_id, rule.insurance_id, rule.service_type_id)) > 1:
        raise ValidationError({"target": "Escolha só um: paciente, convênio ou tipo de atendimento."})
    same = PayoutRule.objects.filter(organization=organization, scope_key=rule.build_scope_key())
    if rule.pk:
        same = same.exclude(pk=rule.pk)
    if same.exists():
        raise ValidationError({"target": "Já existe uma regra para essa combinação. Edite a que existe."})
    rule.save()
    _audit(
        organization=organization,
        actor=actor,
        operation="payout_rule_created" if created else "payout_rule_updated",
        object_id=rule.pk,
        request=request,
    )
    return rule


@transaction.atomic
def delete_rule(*, actor, rule: PayoutRule, request=None) -> None:
    organization, pk = rule.organization, rule.pk
    rule.delete()
    _audit(organization=organization, actor=actor, operation="payout_rule_deleted", object_id=pk, request=request)


# --- Fechamentos ----------------------------------------------------------------------


def _fill(closing: PayoutClosing, rows: list[tuple[Any, PayoutRule, Decimal]]) -> None:
    PayoutItem.objects.bulk_create(
        [
            PayoutItem(
                closing=closing,
                appointment=appointment,
                patient=appointment.patient,
                session_at=appointment.start_time,
                type_label=appointment.type_label[:80],
                base_value=appointment.session_value,
                rule_label=rule_label(rule),
                kind=rule.kind,
                rate=rule.value,
                amount=amount,
            )
            for appointment, rule, amount in rows
        ]
    )
    closing.total = sum((amount for _, _, amount in rows), Decimal("0.00"))
    closing.save(update_fields=["total", "updated_at"])


@transaction.atomic
def generate_drafts(
    *, organization, month: date, actor=None, therapist_ids: set[int] | None = None, request=None
) -> list[PayoutClosing]:
    """Monta os rascunhos do mês. Um rascunho que já existe é refeito com as regras de agora."""

    Organization.objects.select_for_update().filter(pk=organization.pk).exists()
    drafts = PayoutClosing.objects.filter(
        organization=organization, month=month, status=PayoutClosing.Status.DRAFT
    )
    if therapist_ids is not None:
        drafts = drafts.filter(therapist_id__in=therapist_ids)
    existing = {draft.therapist_id: draft for draft in drafts}
    # Solta as sessões dos rascunhos para recalcular tudo de uma vez.
    PayoutItem.objects.filter(closing__in=existing.values()).delete()
    preview = preview_month(organization=organization, month=month)
    result = []
    for therapist_id, rows in preview.due.items():
        if therapist_ids is not None and therapist_id not in therapist_ids:
            continue
        closing = existing.pop(therapist_id, None)
        if closing is None:
            closing = PayoutClosing.objects.create(
                organization=organization, therapist_id=therapist_id, month=month, created_by=actor
            )
        _fill(closing, rows)
        _audit(
            organization=organization,
            actor=actor,
            operation="payout_draft_generated",
            object_id=closing.pk,
            request=request,
        )
        result.append(closing)
    # Rascunho que ficou sem sessão nenhuma não serve para nada.
    for closing in existing.values():
        closing.delete()
    return result


def _locked(closing: PayoutClosing) -> PayoutClosing:
    # A organização antes do fechamento, na mesma ordem de generate_drafts: sem espera cruzada.
    Organization.objects.select_for_update().filter(pk=closing.organization_id).exists()
    return (
        PayoutClosing.objects.select_for_update(of=("self",))
        .select_related("organization", "therapist", "expense")
        .get(pk=closing.pk)
    )


def _require_draft(closing: PayoutClosing) -> None:
    if closing.status != PayoutClosing.Status.DRAFT:
        raise ValidationError("Este fechamento já foi confirmado.")


@transaction.atomic
def discard_draft(*, actor, closing: PayoutClosing, request=None) -> None:
    closing = _locked(closing)
    _require_draft(closing)
    organization, pk = closing.organization, closing.pk
    closing.delete()
    _audit(organization=organization, actor=actor, operation="payout_draft_discarded", object_id=pk, request=request)


def outdated_items(closing: PayoutClosing) -> int:
    """Sessões do rascunho que mudaram depois: excluídas, desmarcadas, movidas ou com outro valor."""

    from apps.scheduling.models import Appointment

    tz = organization_tz(closing.organization)
    count = 0
    for item in closing.items.select_related("appointment"):
        session = item.appointment
        if (
            session is None
            or session.status != Appointment.Status.COMPLETED
            or session.therapist_id != closing.therapist_id
            or session.start_time.astimezone(tz).date().replace(day=1) != closing.month
            or session.session_value != item.base_value
        ):
            count += 1
    return count


def _clinic_owner(organization):
    """A despesa é da clínica: fica com o proprietário, não com quem recebe o repasse."""

    membership = (
        OrganizationMembership.objects.filter(
            owner_q(),
            organization=organization,
            status=OrganizationMembership.Status.ACTIVE,
        )
        .select_related("user")
        .order_by("created_at")
        .first()
    )
    if membership is None:
        raise ValidationError("A clínica não tem um proprietário ativo.")
    return membership.user


@transaction.atomic
def confirm_closing(*, actor, closing: PayoutClosing, due_date: date, request=None) -> PayoutClosing:
    """Confirma e cria uma única despesa, na mesma transação."""

    closing = _locked(closing)
    _require_draft(closing)
    if outdated_items(closing):
        raise ValidationError("Há sessões que mudaram depois deste rascunho. Refaça o rascunho antes de confirmar.")
    if closing.total <= 0:
        raise ValidationError("Este fechamento não tem valor a repassar.")
    expense = FinancialTransaction(
        organization=closing.organization,
        therapist=_clinic_owner(closing.organization),
        transaction_type=FinancialTransaction.TransactionType.EXPENSE,
        category=FinancialTransaction.Category.SERVICES,
        expense_category=ExpenseCategory.objects.filter(
            organization=closing.organization, name__iexact="Repasses"
        ).first(),
        amount=closing.total,
        due_date=due_date,
        beneficiary=closing.therapist.full_name[:180],
        description=f"Repasse de {month_label(closing.month)}",
    )
    expense.full_clean()
    expense.save()
    closing.status = PayoutClosing.Status.CONFIRMED
    closing.expense = expense
    closing.confirmed_by = actor
    closing.confirmed_at = timezone.now()
    closing.save(update_fields=["status", "expense", "confirmed_by", "confirmed_at", "updated_at"])
    _audit(
        organization=closing.organization,
        actor=actor,
        operation="payout_confirmed",
        object_id=closing.pk,
        request=request,
    )
    return closing


def can_reopen(closing: PayoutClosing) -> bool:
    if closing.status != PayoutClosing.Status.CONFIRMED:
        return False
    expense = closing.expense
    return expense is None or (
        expense.payment_status in {Status.PENDING, Status.CANCELLED, Status.REFUNDED}
        and (expense.payment_status == Status.REFUNDED or expense.paid_amount == 0)
    )


@transaction.atomic
def reopen_closing(*, actor, closing: PayoutClosing, request=None) -> PayoutClosing:
    """Volta a rascunho e cancela a despesa ainda não paga."""

    closing = _locked(closing)
    if closing.expense_id:
        # Relê travada: um pagamento registrado agora não pode ser ignorado.
        closing.expense = FinancialTransaction.objects.select_for_update().get(pk=closing.expense_id)
    if not can_reopen(closing):
        raise ValidationError("Só dá para reabrir um fechamento confirmado cuja despesa ainda não foi paga.")
    if PayoutClosing.objects.filter(
        organization=closing.organization,
        therapist=closing.therapist,
        month=closing.month,
        status=PayoutClosing.Status.DRAFT,
    ).exists():
        raise ValidationError("Há outro rascunho deste profissional no mês. Confirme ou descarte antes de reabrir.")
    expense = closing.expense
    if expense is not None and expense.payment_status == Status.PENDING:
        cancel_transaction(financial_transaction=expense)
    closing.status = PayoutClosing.Status.DRAFT
    closing.expense = None
    closing.confirmed_by = None
    closing.confirmed_at = None
    closing.save(update_fields=["status", "expense", "confirmed_by", "confirmed_at", "updated_at"])
    _audit(
        organization=closing.organization,
        actor=actor,
        operation="payout_reopened",
        object_id=closing.pk,
        request=request,
    )
    return closing


# --- Geração automática ---------------------------------------------------------------


@transaction.atomic
def update_settings(*, actor, organization, data: dict[str, Any], request=None) -> PayoutSettings:
    settings, _ = PayoutSettings.objects.select_for_update().get_or_create(organization=organization)
    for name, value in data.items():
        setattr(settings, name, value)
    settings.save(update_fields=[*data, "updated_at"])
    _audit(
        organization=organization,
        actor=actor,
        operation="payout_settings_updated",
        object_id=settings.pk,
        request=request,
    )
    return settings


def previous_month(day: date) -> date:
    return day.replace(year=day.year - 1, month=12, day=1) if day.month == 1 else day.replace(month=day.month - 1, day=1)


@transaction.atomic
def _auto_draft(settings_id: int, now: datetime) -> int:
    settings = (
        PayoutSettings.objects.select_for_update(of=("self",)).select_related("organization").get(pk=settings_id)
    )
    today = now.astimezone(organization_tz(settings.organization)).date()
    month = previous_month(today)
    if not settings.auto_draft or today.day < settings.draft_day or settings.last_auto_month == month:
        return 0
    if plan_lacks_feature(settings.organization, "financial"):
        return 0  # o mês fica em aberto: volta a ser montado se o plano mudar a tempo
    # Quem já tem rascunho no mês fica como está: a rotina não mexe no que alguém conferiu.
    with_draft = set(
        PayoutClosing.objects.filter(
            organization=settings.organization, month=month, status=PayoutClosing.Status.DRAFT
        ).values_list("therapist_id", flat=True)
    )
    due = set(preview_month(organization=settings.organization, month=month).due)
    created = generate_drafts(organization=settings.organization, month=month, therapist_ids=due - with_draft)
    settings.last_auto_month = month
    settings.save(update_fields=["last_auto_month", "updated_at"])
    return len(created)


def generate_automatic_drafts(*, now: datetime | None = None) -> int:
    """Rodada diária: monta, em rascunho, os fechamentos do mês anterior. Nada é confirmado."""

    now = now or timezone.now()
    total = 0
    pending = PayoutSettings.objects.filter(
        auto_draft=True, organization__status=Organization.Status.ACTIVE
    ).values_list("pk", flat=True)
    for settings_id in list(pending):
        try:
            total += _auto_draft(settings_id, now)
        except Exception as exc:  # uma clínica com problema não para as outras
            logger.warning("payout_auto_draft_failed", extra={"reason": exc.__class__.__name__})
    return total
