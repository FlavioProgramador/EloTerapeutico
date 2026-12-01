"""Tarefas assíncronas de contas de usuário."""

from celery import shared_task

from .services.credentials import request_password_reset


@shared_task(name="apps.users.tasks.send_password_reset", ignore_result=True)
def send_password_reset(email: str) -> None:
    """Procura a conta e envia o link de redefinição fora da requisição.

    Rodar no worker deixa a resposta da API com o mesmo tempo para e-mails
    cadastrados e não cadastrados, sem revelar quais contas existem.
    """

    request_password_reset(email=email)


@shared_task(name="apps.users.tasks.send_email_confirmation", ignore_result=True)
def send_email_confirmation(user_id: int) -> None:
    from .models import User
    from .services.email_verification import send_confirmation

    user = User.objects.filter(pk=user_id, is_active=True).first()
    if user is not None:
        send_confirmation(user)
