"""Login com provedores externos (Google e Microsoft) via OpenID Connect.

O fluxo inteiro acontece no servidor:

1. ``start_flow`` gera ``state``, ``nonce`` e o verificador PKCE e devolve a URL
   do provedor mais um ``flow`` assinado, que o BFF guarda em cookie HttpOnly.
2. ``complete_flow`` confere o ``state``, troca o ``code`` pelo ``id_token`` no
   provedor e valida assinatura (JWKS), emissor, audiência, validade e ``nonce``.
3. ``resolve_identity`` decide o desfecho: entra direto (conta já conectada),
   pede a senha para conectar (e-mail já cadastrado) ou segue para o cadastro.

Nenhum token do provedor é guardado ou registrado em log. Os estados
intermediários viajam assinados com ``django.core.signing`` e expiram rápido.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import secrets
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt
from django.conf import settings
from django.core.signing import BadSignature, dumps, loads
from django.db import transaction
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.audit.services import record_audit_event

from ..models import SocialAccount, User
from .email_verification import mark_verified
from .sessions import issue_token_pair

logger = logging.getLogger(__name__)

FLOW_SALT = "users.oauth.flow"
PENDING_SALT = "users.oauth.pending"
# Contas Microsoft pessoais (outlook.com, hotmail.com) sempre têm e-mail confirmado.
MICROSOFT_CONSUMER_TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad"
_MULTI_TENANT = {"common", "organizations", "consumers"}
_TOKEN_TIMEOUT_SECONDS = 10


class SocialAuthError(Exception):
    """Falha pública do fluxo social. ``code`` é estável para o frontend."""

    MESSAGES = {
        "provider_unavailable": "Este provedor de login não está disponível.",
        "invalid_flow": "O login expirou ou foi interrompido. Tente de novo.",
        "provider_error": "Não foi possível confirmar sua conta no provedor. Tente de novo.",
        "email_not_verified": "Sua conta no provedor não tem um e-mail confirmado.",
        "account_unavailable": "Não foi possível entrar com esta conta.",
        "invalid_pending": "O pedido expirou. Entre com o provedor de novo.",
        "invalid_credentials": "E-mail ou senha incorretos.",
        "already_linked": "Esta conta do Elo já está conectada a outro login deste provedor.",
    }

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
        self.message = self.MESSAGES.get(code, self.MESSAGES["provider_error"])


@dataclass(frozen=True)
class ProviderConfig:
    id: str
    name: str
    client_id: str
    client_secret: str
    authorize_url: str
    token_url: str
    jwks_url: str
    scopes: tuple[str, ...]
    tenant: str = ""


@dataclass(frozen=True)
class OAuthIdentity:
    provider: str
    subject: str
    email: str
    email_verified: bool
    full_name: str


def _providers() -> dict[str, ProviderConfig]:
    tenant = getattr(settings, "MICROSOFT_OAUTH_TENANT", "common") or "common"
    microsoft_base = f"https://login.microsoftonline.com/{tenant}"
    return {
        "google": ProviderConfig(
            id="google",
            name="Google",
            client_id=getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", ""),
            client_secret=getattr(settings, "GOOGLE_OAUTH_CLIENT_SECRET", ""),
            authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
            token_url="https://oauth2.googleapis.com/token",  # nosec B105,B106
            jwks_url="https://www.googleapis.com/oauth2/v3/certs",
            scopes=("openid", "email", "profile"),
        ),
        "microsoft": ProviderConfig(
            id="microsoft",
            name="Microsoft",
            client_id=getattr(settings, "MICROSOFT_OAUTH_CLIENT_ID", ""),
            client_secret=getattr(settings, "MICROSOFT_OAUTH_CLIENT_SECRET", ""),
            authorize_url=f"{microsoft_base}/oauth2/v2.0/authorize",
            token_url=f"{microsoft_base}/oauth2/v2.0/token",
            jwks_url=f"{microsoft_base}/discovery/v2.0/keys",
            scopes=("openid", "email", "profile"),
            tenant=tenant,
        ),
    }


def configured_providers() -> list[ProviderConfig]:
    return [item for item in _providers().values() if item.client_id and item.client_secret]


def get_provider(provider_id: str) -> ProviderConfig:
    provider = _providers().get(provider_id)
    if provider is None or not (provider.client_id and provider.client_secret):
        raise SocialAuthError("provider_unavailable")
    return provider


def redirect_uri(provider: ProviderConfig) -> str:
    base = str(getattr(settings, "FRONTEND_URL", "http://localhost:3000")).rstrip("/")
    return f"{base}/api/auth/oauth/{provider.id}/callback"


def safe_next_path(value: object) -> str:
    """Só aceita caminhos internos (``/algo``), nunca URLs externas."""

    text = str(value or "")
    if not text.startswith("/") or text.startswith("//") or "\\" in text or "://" in text:
        return ""
    return text[:300]


def _pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def start_flow(provider_id: str, *, next_path: str = "") -> dict[str, str]:
    provider = get_provider(provider_id)
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    verifier = secrets.token_urlsafe(64)
    flow = dumps(
        {"p": provider.id, "s": state, "n": nonce, "v": verifier, "next": safe_next_path(next_path)},
        salt=FLOW_SALT,
        compress=True,
    )
    params = {
        "client_id": provider.client_id,
        "redirect_uri": redirect_uri(provider),
        "response_type": "code",
        "scope": " ".join(provider.scopes),
        "state": state,
        "nonce": nonce,
        "code_challenge": _pkce_challenge(verifier),
        "code_challenge_method": "S256",
        "prompt": "select_account",
    }
    return {"authorization_url": f"{provider.authorize_url}?{urlencode(params)}", "flow": flow}


def _load_flow(flow: str, provider: ProviderConfig, state: str) -> dict[str, Any]:
    try:
        data = loads(flow, salt=FLOW_SALT, max_age=settings.OAUTH_FLOW_MAX_AGE_SECONDS)
    except BadSignature as exc:
        raise SocialAuthError("invalid_flow") from exc
    if not isinstance(data, dict) or data.get("p") != provider.id:
        raise SocialAuthError("invalid_flow")
    if not state or not hmac.compare_digest(str(data.get("s", "")), state):
        raise SocialAuthError("invalid_flow")
    return data


def _exchange_code(provider: ProviderConfig, code: str, verifier: str) -> str:
    try:
        response = httpx.post(
            provider.token_url,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri(provider),
                "client_id": provider.client_id,
                "client_secret": provider.client_secret,
                "code_verifier": verifier,
            },
            headers={"Accept": "application/json"},
            timeout=_TOKEN_TIMEOUT_SECONDS,
        )
    except httpx.HTTPError as exc:
        logger.warning(
            "oauth_token_exchange_failed", extra={"provider": provider.id, "error_type": exc.__class__.__name__}
        )
        raise SocialAuthError("provider_error") from exc
    if response.status_code != 200:
        logger.warning("oauth_token_exchange_rejected", extra={"provider": provider.id, "status": response.status_code})
        raise SocialAuthError("provider_error")
    try:
        id_token = response.json().get("id_token")
    except ValueError as exc:
        raise SocialAuthError("provider_error") from exc
    if not isinstance(id_token, str) or not id_token:
        raise SocialAuthError("provider_error")
    return id_token


_jwk_clients: dict[str, jwt.PyJWKClient] = {}


def _jwk_client(url: str) -> jwt.PyJWKClient:
    client = _jwk_clients.get(url)
    if client is None:
        client = jwt.PyJWKClient(url, cache_keys=True, lifespan=3600, timeout=_TOKEN_TIMEOUT_SECONDS)
        _jwk_clients[url] = client
    return client


def _signing_key(provider: ProviderConfig, id_token: str):
    return _jwk_client(provider.jwks_url).get_signing_key_from_jwt(id_token).key


def _issuer_is_valid(provider: ProviderConfig, claims: dict[str, Any]) -> bool:
    issuer = claims.get("iss")
    if provider.id == "google":
        return issuer in {"https://accounts.google.com", "accounts.google.com"}
    tenant_id = str(claims.get("tid") or "")
    if not tenant_id or issuer != f"https://login.microsoftonline.com/{tenant_id}/v2.0":
        return False
    if provider.tenant == "consumers":
        return tenant_id == MICROSOFT_CONSUMER_TENANT
    if provider.tenant == "organizations":
        return tenant_id != MICROSOFT_CONSUMER_TENANT
    return provider.tenant in _MULTI_TENANT or tenant_id == provider.tenant


def _email_is_verified(provider: ProviderConfig, claims: dict[str, Any]) -> bool:
    if provider.id == "google":
        return claims.get("email_verified") is True
    # Microsoft: contas pessoais têm e-mail confirmado; contas corporativas só
    # com a claim opcional ``xms_edov`` habilitada no registro do app.
    return claims.get("tid") == MICROSOFT_CONSUMER_TENANT or claims.get("xms_edov") in (True, "1", 1)


def verify_id_token(provider: ProviderConfig, id_token: str, *, nonce: str) -> OAuthIdentity:
    try:
        claims = jwt.decode(
            id_token,
            _signing_key(provider, id_token),
            algorithms=["RS256"],
            audience=provider.client_id,
            leeway=60,
            options={"require": ["exp", "iat", "iss", "aud", "sub"]},
        )
    except (jwt.PyJWTError, jwt.PyJWKClientError) as exc:
        logger.warning("oauth_id_token_invalid", extra={"provider": provider.id, "error_type": exc.__class__.__name__})
        raise SocialAuthError("provider_error") from exc
    if not _issuer_is_valid(provider, claims):
        raise SocialAuthError("provider_error")
    if not nonce or not hmac.compare_digest(str(claims.get("nonce", "")), nonce):
        raise SocialAuthError("invalid_flow")
    email = str(claims.get("email") or "").strip()
    return OAuthIdentity(
        provider=provider.id,
        subject=str(claims["sub"]),
        email=email,
        email_verified=bool(email) and _email_is_verified(provider, claims),
        full_name=str(claims.get("name") or "").strip()[:255],
    )


def complete_flow(provider_id: str, *, code: str, state: str, flow: str) -> tuple[OAuthIdentity, str]:
    provider = get_provider(provider_id)
    data = _load_flow(flow, provider, state)
    if not code:
        raise SocialAuthError("invalid_flow")
    id_token = _exchange_code(provider, code, str(data["v"]))
    identity = verify_id_token(provider, id_token, nonce=str(data["n"]))
    return identity, safe_next_path(data.get("next"))


def _pending(kind: str, identity: OAuthIdentity, **extra: Any) -> str:
    payload = {"k": kind, "p": identity.provider, "sub": identity.subject, "email": identity.email, **extra}
    return dumps(payload, salt=PENDING_SALT, compress=True)


def read_pending(token: str, *, kind: str | None = None) -> dict[str, Any]:
    try:
        data = loads(token or "", salt=PENDING_SALT, max_age=settings.OAUTH_PENDING_MAX_AGE_SECONDS)
    except BadSignature as exc:
        raise SocialAuthError("invalid_pending") from exc
    if not isinstance(data, dict) or data.get("p") not in SocialAccount.Provider.values:
        raise SocialAuthError("invalid_pending")
    if kind and data.get("k") != kind:
        raise SocialAuthError("invalid_pending")
    return data


def _login_result(user: User, request) -> dict[str, Any]:
    from ..api.serializers import UserProfileSerializer
    from . import mfa

    if mfa.is_enabled(user):
        # Google/Microsoft não dispensam a verificação em duas etapas.
        return {"status": "mfa_required", "mfa_token": mfa.issue_challenge(user)}

    return {
        "status": "authenticated",
        **issue_token_pair(user=user, request=request),
        "user": UserProfileSerializer(user).data,
    }


def resolve_identity(identity: OAuthIdentity, *, request) -> dict[str, Any]:
    account = (
        SocialAccount.objects.select_related("user")
        .filter(provider=identity.provider, subject=identity.subject)
        .first()
    )
    if account is not None:
        user = account.user
        if not user.is_active or user.is_locked():
            raise SocialAuthError("account_unavailable")
        account.last_login_at = timezone.now()
        update_fields = ["last_login_at"]
        if identity.email and identity.email != account.email:
            account.email = identity.email
            update_fields.append("email")
        account.save(update_fields=update_fields)
        if identity.email_verified and identity.email.casefold() == user.email.casefold():
            mark_verified(user)
        return _login_result(user, request)

    if not identity.email_verified:
        raise SocialAuthError("email_not_verified")

    existing = User.objects.filter(email__iexact=identity.email).first()
    if existing is not None:
        # Nunca conecta sozinho: quem já tem senha confirma que é dono da conta.
        return {
            "status": "link_required",
            "pending": _pending("link", identity, uid=existing.pk),
            "email": existing.email,
        }
    return {
        "status": "signup_required",
        "pending": _pending("signup", identity, name=identity.full_name),
        "email": identity.email,
        "full_name": identity.full_name,
    }


def _audit_link(account: SocialAccount, request, reason: str) -> None:
    record_audit_event(
        action=AuditLog.Action.CREATE,
        actor=account.user,
        resource=account,
        resource_repr=f"users.SocialAccount#{account.pk}:{account.provider}:{reason}",
        request=request,
        source="users.social_auth",
        on_commit=True,
    )


def link_with_password(token: str, password: str, *, request) -> dict[str, Any]:
    data = read_pending(token, kind="link")
    try:
        user_id = int(data.get("uid") or 0)
    except (TypeError, ValueError) as exc:
        raise SocialAuthError("invalid_pending") from exc
    user = User.objects.filter(pk=user_id).first()
    if user is None or user.email.lower() != str(data.get("email", "")).lower():
        raise SocialAuthError("invalid_pending")

    password_is_valid = user.check_password(password or "")
    if user.is_locked():
        raise SocialAuthError("invalid_credentials")
    if not password_is_valid:
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= 5:
            user.lock_account(minutes=30)
        else:
            user.save(update_fields=["failed_login_attempts"])
        raise SocialAuthError("invalid_credentials")
    if not user.is_active:
        raise SocialAuthError("account_unavailable")
    user.reset_login_attempts()

    # O contador de tentativas acima fica fora da transação para não ser
    # desfeito quando a senha está errada.
    with transaction.atomic():
        if SocialAccount.objects.filter(user=user, provider=data["p"]).exclude(subject=data["sub"]).exists():
            raise SocialAuthError("already_linked")
        account, created = SocialAccount.objects.get_or_create(
            provider=data["p"],
            subject=data["sub"],
            defaults={"user": user, "email": data.get("email", ""), "last_login_at": timezone.now()},
        )
        if account.user_id != user.pk:
            raise SocialAuthError("already_linked")
        if created:
            _audit_link(account, request, "linked")
        # O pedido de conexão só nasce de um e-mail que o provedor já confirmou.
        mark_verified(user)
        return _login_result(user, request)


def attach_signup_identity(user: User, data: dict[str, Any], *, request) -> SocialAccount:
    """Conecta a identidade do cadastro social ao usuário recém-criado."""

    account = SocialAccount.objects.create(
        user=user,
        provider=data["p"],
        subject=data["sub"],
        email=data.get("email", ""),
        last_login_at=timezone.now(),
    )
    _audit_link(account, request, "signup")
    return account
