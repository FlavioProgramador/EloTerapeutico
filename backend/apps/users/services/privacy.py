"""Direitos do titular sobre a própria conta: exportar dados, pedir exclusão e
gerenciar logins conectados.

Escopo: dados da conta da pessoa (perfil, acessos, consentimentos, vínculos).
Prontuários e cadastros de pacientes pertencem ao consultório (controlador) e
seguem as regras de guarda do prontuário; não entram nesta exportação.
"""

from __future__ import annotations

import logging
from typing import Any

from django.conf import settings
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event

from ..models import AccountDeletionRequest, AuthSession, SocialAccount, User
from . import mfa

logger = logging.getLogger(__name__)


class PrivacyError(Exception):
    MESSAGES = {
        "invalid_password": "Senha incorreta.",  # nosec B105
        "already_pending": "Já existe um pedido de exclusão em análise.",
        "nothing_pending": "Não há pedido de exclusão em análise.",
        "last_login_method": (
            "Este é o seu único jeito de entrar. Crie uma senha em “Esqueci minha senha” antes de desconectar."
        ),
        "not_linked": "Esta conta não está conectada.",
    }

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
        self.message = self.MESSAGES[code]


def _iso(value) -> str | None:
    return value.isoformat() if value else None


def export_account_data(user: User, *, request=None) -> dict[str, Any]:
    from apps.billing.models import Subscription
    from apps.documents.models import ProfessionalSignature
    from apps.organizations.models import OrganizationMembership

    memberships = OrganizationMembership.objects.select_related("organization").filter(user=user)
    data = {
        "gerado_em": timezone.now().isoformat(),
        "observacao": (
            "Dados da sua conta no Elo Terapêutico. Prontuários e cadastros de pacientes pertencem ao "
            "consultório e seguem o prazo legal de guarda; peça-os ao responsável pelo consultório."
        ),
        "perfil": {
            "nome": user.full_name,
            "nome_de_exibicao": user.display_name,
            "email": user.email,
            "email_confirmado_em": _iso(user.email_verified_at),
            "telefone": user.phone,
            "profissao": user.profession,
            "especialidade": user.specialty,
            "registro_profissional": user.crp_number,
            "cadastro_em": _iso(user.date_joined),
            "ultimo_login": _iso(user.last_login),
        },
        "consentimentos": {
            "termos_aceitos_em": _iso(user.terms_accepted_at),
            "privacidade_aceita_em": _iso(user.privacy_accepted_at),
        },
        "seguranca": {
            "verificacao_em_duas_etapas": mfa.is_enabled(user),
            "logins_conectados": [
                {
                    "provedor": account.get_provider_display(),
                    "email": account.email,
                    "conectado_em": _iso(account.created_at),
                }
                for account in SocialAccount.objects.filter(user=user)
            ],
            "sessoes": [
                {
                    "dispositivo": session.user_agent,
                    "criada_em": _iso(session.created_at),
                    "ultima_atividade": _iso(session.last_seen_at),
                    "encerrada_em": _iso(session.revoked_at),
                }
                for session in AuthSession.objects.filter(user=user).order_by("-created_at")[:200]
            ],
        },
        "organizacoes": [
            {"nome": item.organization.name, "papel": item.get_role_display(), "situacao": item.get_status_display()}
            for item in memberships
        ],
        "assinatura_nos_documentos": [
            {"organizacao": item.organization.name, "atualizada_em": _iso(item.updated_at), "imagem_png_base64": item.image}
            for item in ProfessionalSignature.objects.select_related("organization").filter(user=user)
        ],
        "assinaturas": [
            {"plano": item.plan.name, "situacao": item.get_status_display(), "criada_em": _iso(item.created_at)}
            for item in Subscription.objects.select_related("plan").filter(user=user).order_by("-created_at")
        ],
    }
    record_audit_event(
        action=AuditLog.Action.EXPORT,
        actor=user,
        resource=user,
        resource_repr=f"users.User#{user.pk}:account_export",
        request=request,
        source="users.privacy",
        on_commit=True,
    )
    return data


def _notify_privacy_contact(deletion: AccountDeletionRequest) -> None:
    recipient = getattr(settings, "PRIVACY_CONTACT_EMAIL", "") or getattr(settings, "DEFAULT_FROM_EMAIL", "")
    if not recipient:
        return
    try:
        send_mail(
            "Pedido de exclusão de conta — Elo Terapêutico",
            (
                f"Pedido #{deletion.pk} do usuário #{deletion.user_id} em {deletion.requested_at:%d/%m/%Y %H:%M}.\n"
                "Analise no Django Admin (Usuários › Pedidos de exclusão de conta). "
                "Verifique pacientes e prontuários sob guarda antes de concluir."
            ),
            settings.DEFAULT_FROM_EMAIL,
            [recipient],
            fail_silently=False,
        )
    except Exception as exc:
        logger.warning("deletion_request_notification_failed", extra={"exception_type": exc.__class__.__name__})


def current_deletion_request(user: User) -> AccountDeletionRequest | None:
    return AccountDeletionRequest.objects.filter(user=user, status=AccountDeletionRequest.Status.PENDING).first()


def request_account_deletion(
    user: User, *, password: str | None, reason: str = "", request=None
) -> AccountDeletionRequest:
    if user.has_usable_password() and not user.check_password(password or ""):
        raise PrivacyError("invalid_password")
    try:
        with transaction.atomic():
            deletion = AccountDeletionRequest.objects.create(user=user, reason=(reason or "")[:1000])
    except IntegrityError as exc:
        raise PrivacyError("already_pending") from exc
    record_audit_event(
        action=AuditLog.Action.CREATE,
        actor=user,
        resource=deletion,
        resource_repr=f"users.AccountDeletionRequest#{deletion.pk}",
        request=request,
        source="users.privacy",
        on_commit=True,
    )
    transaction.on_commit(lambda: _notify_privacy_contact(deletion))
    return deletion


def cancel_account_deletion(user: User) -> None:
    updated = AccountDeletionRequest.objects.filter(user=user, status=AccountDeletionRequest.Status.PENDING).update(
        status=AccountDeletionRequest.Status.CANCELED,
        resolved_at=timezone.now(),
    )
    if not updated:
        raise PrivacyError("nothing_pending")


def connected_accounts(user: User) -> list[dict[str, Any]]:
    return [
        {
            "provider": account.provider,
            "provider_name": account.get_provider_display(),
            "email": account.email,
            "created_at": account.created_at,
            "last_login_at": account.last_login_at,
        }
        for account in SocialAccount.objects.filter(user=user).order_by("provider")
    ]


@transaction.atomic
def unlink_account(user: User, provider: str, *, request=None) -> None:
    account = SocialAccount.objects.select_for_update().filter(user=user, provider=provider).first()
    if account is None:
        raise PrivacyError("not_linked")
    others = SocialAccount.objects.filter(user=user).exclude(pk=account.pk).exists()
    if not user.has_usable_password() and not others:
        raise PrivacyError("last_login_method")
    record_audit_event(
        action=AuditLog.Action.DELETE,
        actor=user,
        resource=user,
        resource_repr=f"users.SocialAccount:{account.provider}:unlinked",
        request=request,
        source="users.privacy",
        on_commit=True,
    )
    account.delete()
