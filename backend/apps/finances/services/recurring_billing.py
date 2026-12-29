"""Cobrança recorrente das mensalidades: cria a cobrança do mês e manda o link de pagamento.

Roda uma vez por dia (Celery beat ou ``process_communications``). Para cada
mensalidade ativa, quando faltam ``reminder_days_before`` dias (5 se vazio) para
o próximo vencimento, cria a cobrança daquele vencimento (uma só, mesmo se a
rotina rodar de novo), avança a próxima data e, com o Mercado Pago conectado,
manda ao paciente o link de pagamento por e-mail. A baixa continua automática
pelo pagamento online.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta

from django.db import transaction
from django.utils import timezone

from apps.billing.services.features import plan_lacks_feature
from apps.finances.models import MonthlySubscription
from apps.finances.services.monthly_subscriptions import follow_patient_therapist, subscription_charge

logger = logging.getLogger(__name__)

DEFAULT_LEAD_DAYS = 5
MAX_CATCH_UP = 3  # mensalidade parada há meses: no máximo 3 vencimentos por rodada


def _lead_days(subscription: MonthlySubscription) -> int:
    value = subscription.reminder_days_before
    return DEFAULT_LEAD_DAYS if value is None else max(0, min(int(value), 28))


def _send_link(charge) -> bool:
    from apps.finances.services.online_payments import active_account, issue_payment_link

    if active_account(charge.organization) is None or not (charge.patient.email or "").strip():
        return False
    try:
        return bool(issue_payment_link(financial_transaction=charge, actor=charge.therapist).get("email_sent"))
    except Exception as exc:  # cobrança já paga, valor zerado etc.: segue sem link
        logger.info("recurring_billing_link_skipped", extra={"reason": exc.__class__.__name__})
        return False


def bill_subscription(subscription_id: int, *, today: date) -> list:
    """Cria as cobranças vencendo para uma mensalidade. Devolve as cobranças novas."""

    created = []
    with transaction.atomic():
        subscription = (
            MonthlySubscription.objects.select_for_update()
            .select_related("organization", "patient", "therapist")
            .get(pk=subscription_id)
        )
        paused = plan_lacks_feature(subscription.organization, "financial")
        for _ in range(MAX_CATCH_UP):
            due = subscription.next_billing_date
            if (
                subscription.status != MonthlySubscription.Status.ACTIVE
                or due is None
                or due - timedelta(days=_lead_days(subscription)) > today
            ):
                break
            if subscription.end_date and due > subscription.end_date:
                subscription.status = MonthlySubscription.Status.ENDED
                subscription.save(update_fields=["status", "updated_at"])
                break
            if paused:
                # O plano da clínica não inclui o Financeiro: ela não conseguiria cancelar
                # nem editar a mensalidade, então o paciente não é cobrado. O vencimento
                # avança só quando chega, para a volta ao plano não cobrar atrasados.
                if due > today:
                    break
                subscription.next_billing_date = subscription.next_billing_date_after(due)
                subscription.save(update_fields=["next_billing_date", "updated_at"])
                continue
            charge, was_created = subscription_charge(subscription=subscription, due_date=due)
            if was_created:
                created.append(charge)
            subscription.next_billing_date = subscription.next_billing_date_after(due)
            subscription.save(update_fields=["next_billing_date", "updated_at"])
    return created


def bill_due_subscriptions(*, today: date | None = None) -> int:
    """Rodada diária: cobra as mensalidades no prazo e manda os links. Devolve quantas cobranças criou."""

    today = today or timezone.localdate()
    # Troca de terapeuta feita fora do cadastro do paciente travaria a cobrança.
    follow_patient_therapist()
    horizon = today + timedelta(days=28)
    candidates = MonthlySubscription.objects.filter(
        status=MonthlySubscription.Status.ACTIVE,
        next_billing_date__isnull=False,
        next_billing_date__lte=horizon,
    ).values_list("pk", flat=True)
    total = 0
    for subscription_id in list(candidates):
        try:
            new_charges = bill_subscription(subscription_id, today=today)
        except Exception as exc:  # uma mensalidade com problema não para as outras
            logger.warning("recurring_billing_failed", extra={"reason": exc.__class__.__name__})
            continue
        for charge in new_charges:
            _send_link(charge)
        total += len(new_charges)
    return total
