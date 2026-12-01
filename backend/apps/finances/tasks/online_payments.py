from celery import shared_task


@shared_task(
    name="apps.finances.tasks.reconcile_online_payments",
    acks_late=True,
    ignore_result=True,
    soft_time_limit=100,
    time_limit=120,
)
def reconcile_online_payments() -> int:
    """Confere no Mercado Pago os pagamentos online em aberto (caso o webhook não chegue)."""

    from apps.finances.services.online_payments import reconcile_open_payments

    return reconcile_open_payments()


@shared_task(
    name="apps.finances.tasks.reconcile_online_payment_reversals",
    acks_late=True,
    ignore_result=True,
    soft_time_limit=280,
    time_limit=300,
)
def reconcile_online_payment_reversals() -> int:
    """Procura estornos e contestações de pagamentos online já baixados (caso o webhook não chegue)."""

    from apps.finances.services.online_payments import reconcile_reversals

    return reconcile_reversals()
