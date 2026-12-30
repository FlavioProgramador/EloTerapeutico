"""Aplicação Celery do Elo Terapêutico."""

import os

from celery import Celery

# Servidor e workers: sem a variável, valem os settings de produção, que se recusam a
# subir sem segredos. É este arquivo que decide, porque ``config/__init__`` o importa
# antes do ``wsgi``. No desenvolvimento, ``manage.py`` e o Compose definem a variável.
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.production")

app = Celery("elo_terapeutico")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.autodiscover_tasks()


@app.task(bind=True, ignore_result=True, name="config.celery.debug_task")
def debug_task(self):
    return {"task_id": self.request.id}
