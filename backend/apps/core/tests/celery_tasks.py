"""Executa tarefas Celery nos testes com as novas tentativas, como faria o worker."""

from __future__ import annotations

from django.test import override_settings


def run_task(task, *args, **options):
    """Roda a tarefa e cada nova tentativa em sequência, sem esperar os intervalos.

    Os testes usam ``CELERY_TASK_EAGER_PROPAGATES=True``, que para no primeiro
    ``Retry``. Aqui a cadeia vai até o fim e só o erro definitivo é levantado.
    """

    with override_settings(CELERY_TASK_EAGER_PROPAGATES=False):
        result = task.apply(args=args, **options)
    return result.get()
