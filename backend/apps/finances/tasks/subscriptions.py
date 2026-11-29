from celery import shared_task


@shared_task(
    name="apps.finances.tasks.bill_due_subscriptions",
    acks_late=True,
    ignore_result=True,
    soft_time_limit=280,
    time_limit=300,
)
def bill_due_subscriptions() -> int:
    """Cria as cobranças das mensalidades no prazo e manda o link de pagamento."""

    from apps.finances.services.recurring_billing import bill_due_subscriptions as run

    return run()
