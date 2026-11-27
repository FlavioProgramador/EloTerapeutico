"""Integração de convites com a fila persistente de Comunicações."""

from __future__ import annotations

from django.conf import settings


def enqueue_invitation_email(*, invitation, raw_token: str) -> None:
    from django.utils import timezone

    from apps.communications.services.email_layout import render_branded_email
    from apps.communications.services.system import create_system_email

    base_url = settings.FRONTEND_URL.rstrip("/")
    acceptance_url = f"{base_url}/convites/aceitar/{raw_token}"
    organization = invitation.organization.name
    inviter = (getattr(invitation.invited_by, "full_name", "") or "Alguém da equipe").strip()
    role = invitation.get_role_display()
    expires = timezone.localtime(invitation.expires_at).strftime("%d/%m/%Y às %H:%M")
    subject = f"{inviter} convidou você para a equipe de {organization}"
    paragraphs = [
        f"{inviter} convidou você para fazer parte da equipe de {organization} no Elo Terapêutico, "
        "a plataforma de gestão do consultório.",
        "Para aceitar, entre com este mesmo e-mail. Se ainda não tem conta no Elo, você cria uma "
        "em menos de um minuto.",
    ]
    body = (
        "\n\n".join(paragraphs)
        + f"\n\nPapel: {role}\nVálido até: {expires}\n\nAceitar convite: {acceptance_url}"
        "\n\nO link é pessoal e vale uma vez. Se você não esperava este convite, ignore esta mensagem."
    )
    create_system_email(
        owner=invitation.invited_by,
        created_by=invitation.invited_by,
        destination=invitation.email,
        subject=subject,
        body=body,
        body_html=render_branded_email(
            title=f"Convite para a equipe de {organization}",
            preheader=f"{inviter} convidou você como {role}.",
            paragraphs=paragraphs,
            details=[("Equipe", organization), ("Papel", role), ("Convidado por", inviter), ("Válido até", expires)],
            cta_label="Aceitar convite",
            cta_url=acceptance_url,
            footer_note=(
                "O link é pessoal e vale uma vez. Se você não esperava este convite, pode ignorar "
                "esta mensagem com segurança: nada muda na sua conta."
            ),
        ),
        idempotency_key=f"organization-invitation:{invitation.pk}:{invitation.updated_at.timestamp()}",
        source_object_type="organization_invitation",
        source_object_id=str(invitation.pk),
        organization=invitation.organization,
    )
