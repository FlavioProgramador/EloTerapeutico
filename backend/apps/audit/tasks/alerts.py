"""Aviso por e-mail quando a escrita da auditoria começa a falhar."""

from __future__ import annotations

from celery import shared_task
from django.conf import settings
from django.core.mail import send_mail


@shared_task(
    name="apps.audit.tasks.send_audit_failure_alert",
    ignore_result=True,
)
def send_audit_failure_alert(*, action: str, source: str, exception_type: str, started_at: str) -> None:
    """Avisa a equipe técnica que a auditoria começou a falhar.

    O e-mail não leva dado de paciente nem conteúdo do evento: só a ação, a
    origem e o tipo do erro, para quem for investigar saber por onde começar.
    """

    recipients = list(getattr(settings, "AUDIT_ALERT_EMAILS", None) or [])
    if not recipients:
        return
    send_mail(
        subject="[Elo Terapêutico] A auditoria está falhando",
        message=(
            "O registro de auditoria começou a falhar e as operações seguem sem rastro.\n\n"
            f"Início: {started_at}\n"
            f"Ação: {action}\n"
            f"Origem: {source}\n"
            f"Erro: {exception_type}\n\n"
            "Novas falhas desta hora só são contadas; o total das últimas 24 horas "
            "aparece no painel do admin. Verifique o banco e os logs "
            "(audit_log_write_failed)."
        ),
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=recipients,
        fail_silently=False,
    )
