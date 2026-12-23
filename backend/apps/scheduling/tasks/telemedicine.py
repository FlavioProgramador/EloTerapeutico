from celery import shared_task

from apps.scheduling.services.telemedicine import expire_telemedicine_rooms
from apps.scheduling.services.telemedicine_rooms import (
    finish_abandoned_telemedicine_rooms,
    mark_telemedicine_no_shows,
)


@shared_task(
    name="apps.scheduling.tasks.expire_stale_telemedicine_rooms",
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=3,
)
def expire_stale_telemedicine_rooms(self, batch_size: int = 100) -> int:
    del self
    # Antes de expirar: sala sem paciente depois do prazo de entrada vira
    # "Paciente não compareceu" em vez de "Expirada".
    no_shows = mark_telemedicine_no_shows(batch_size=batch_size)
    # Mesmo motivo: consulta que aconteceu e esvaziou termina como "Finalizada".
    finished = finish_abandoned_telemedicine_rooms(batch_size=batch_size)
    return no_shows + finished + expire_telemedicine_rooms(batch_size=batch_size)
