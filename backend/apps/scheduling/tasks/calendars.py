from celery import shared_task


@shared_task(
    name="apps.scheduling.tasks.import_external_calendars",
    acks_late=True,
    ignore_result=True,
    soft_time_limit=280,
    time_limit=300,
)
def import_external_calendars() -> int:
    """Atualiza os horários ocupados das agendas pessoais conectadas por link iCal."""

    from apps.scheduling.services.calendar_sync import import_all

    return import_all()
