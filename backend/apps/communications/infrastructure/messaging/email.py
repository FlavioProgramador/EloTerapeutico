"""Integração isolada de envio de e-mails transacionais."""

from django.conf import settings
from django.core.mail import send_mail


def send_password_reset_email(*, recipient: str, user_name: str, reset_url: str) -> None:
    subject = "Redefinição de senha — Elo Terapêutico"
    message = (
        f"Olá, {user_name}.\n\n"
        "Você solicitou a redefinição de senha para sua conta no Elo Terapêutico.\n"
        "Para prosseguir, acesse o link abaixo:\n"
        f"{reset_url}\n\n"
        "Este link é válido por tempo limitado.\n"
        "Caso não tenha solicitado, desconsidere este e-mail.\n"
    )
    send_mail(
        subject,
        message,
        settings.DEFAULT_FROM_EMAIL,
        [recipient],
        fail_silently=False,
    )


def send_email_confirmation(*, recipient: str, user_name: str, confirm_url: str) -> None:
    subject = "Confirme seu e-mail — Elo Terapêutico"
    message = (
        f"Olá, {user_name}.\n\n"
        "Para concluir seu cadastro no Elo Terapêutico, confirme seu e-mail pelo link abaixo:\n"
        f"{confirm_url}\n\n"
        "O link vale por 3 dias.\n"
        "Se você não criou esta conta, desconsidere este e-mail.\n"
    )
    send_mail(
        subject,
        message,
        settings.DEFAULT_FROM_EMAIL,
        [recipient],
        fail_silently=False,
    )


def send_signature_code(
    *, recipient: str, signer_name: str, clinic_name: str, document_title: str, code: str, minutes: int
) -> None:
    """Direto pelo sistema: no histórico de Comunicações, a equipe da clínica leria o código."""

    send_mail(
        "Código para assinar o documento",
        (
            f"Olá, {signer_name.split()[0]}.\n\n"
            f"Seu código para assinar “{document_title}”, de {clinic_name}, é:\n\n"
            f"{code}\n\n"
            f"Ele vale por {minutes} minutos. Não passe o código para ninguém, nem para a clínica.\n"
            "Se não foi você que pediu, ignore esta mensagem: nada é assinado sem o código.\n"
        ),
        settings.DEFAULT_FROM_EMAIL,
        [recipient],
        fail_silently=False,
    )
