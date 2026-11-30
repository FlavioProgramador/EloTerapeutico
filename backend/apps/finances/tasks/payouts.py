from celery import shared_task


@shared_task(
    name="apps.finances.tasks.generate_payout_drafts",
    acks_late=True,
    ignore_result=True,
    soft_time_limit=280,
    time_limit=300,
)
def generate_payout_drafts() -> int:
    """Monta, em rascunho, os fechamentos do mês anterior das clínicas que ligaram a rotina."""

    from apps.finances.services.payouts import generate_automatic_drafts

    return generate_automatic_drafts()
