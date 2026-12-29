"""Pagamento online de cobranças com o Checkout Pro do Mercado Pago.

Fluxo:
1. A organização conecta a própria conta (Access Token, guardado criptografado).
2. A equipe gera um link para a cobrança; o paciente abre a página pública.
3. "Pagar com Mercado Pago" cria uma preferência com o valor em aberto, calculado
   aqui no servidor, e manda o paciente para o ``init_point``.
4. A baixa acontece quando o pagamento aprovado é confirmado na API do Mercado
   Pago: pelo webhook, quando o paciente volta à página, ou por "Verificar".
   Nunca a partir de parâmetros de URL ou do corpo do webhook sem buscar de novo.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation
from urllib.parse import urlparse

from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from django.db import transaction
from django.utils import timezone

from apps.finances.models import FinancialTransaction, OnlinePayment, PaymentGatewayAccount

logger = logging.getLogger(__name__)

PAYMENT_LINK_TTL_HOURS = 24 * 30
# Reaproveita a preferência recém-criada em vez de abrir uma nova a cada clique.
PREFERENCE_REUSE_HOURS = 12
WEBHOOK_TOLERANCE_SECONDS = 15 * 60

_STATUS_MAP = {
    "approved": OnlinePayment.Status.APPROVED,
    "authorized": OnlinePayment.Status.PENDING,
    "pending": OnlinePayment.Status.PENDING,
    "in_process": OnlinePayment.Status.PENDING,
    "in_mediation": OnlinePayment.Status.DISPUTED,
    "rejected": OnlinePayment.Status.REJECTED,
    "cancelled": OnlinePayment.Status.CANCELLED,
    "refunded": OnlinePayment.Status.REFUNDED,
    "charged_back": OnlinePayment.Status.CHARGED_BACK,
}


# --- Conta ------------------------------------------------------------------


def _sdk(access_token: str):
    import mercadopago
    from mercadopago.config import RequestOptions

    return mercadopago.SDK(access_token, request_options=RequestOptions(connection_timeout=15.0, max_retries=2))


def gateway_account_for(organization) -> PaymentGatewayAccount | None:
    """Conta da organização, ativa ou não (a tela mostra o estado)."""

    return PaymentGatewayAccount.objects.filter(organization=organization).first()


def active_account(organization) -> PaymentGatewayAccount | None:
    account = PaymentGatewayAccount.objects.filter(organization=organization).first()
    if account is None or not account.is_active or not account.access_token:
        return None
    return account


def webhook_url(account: PaymentGatewayAccount) -> str:
    base = str(getattr(settings, "BACKEND_PUBLIC_URL", "") or "").rstrip("/")
    if not base:
        return ""
    return f"{base}/api/v1/public/payments/mercadopago/{account.webhook_key}/"


def connect_mercado_pago(*, organization, actor, access_token: str, webhook_secret: str | None) -> PaymentGatewayAccount:
    """Valida o token na API (``/users/me``) e só então grava a conexão."""

    token = (access_token or "").strip()
    account = PaymentGatewayAccount.objects.filter(organization=organization).first()
    if not token:
        if account is None or not account.access_token:
            raise ValidationError({"access_token": "Informe o Access Token da sua conta Mercado Pago."})  # nosec B105
        token = account.access_token
    if not token.startswith(("APP_USR-", "TEST-")):
        raise ValidationError({"access_token": "Use o Access Token (começa com APP_USR-), não a Public Key."})  # nosec B105

    try:
        result = _sdk(token).user().get()
    except Exception as exc:  # rede, DNS, timeout
        logger.info("mercadopago_connect_failed", extra={"reason": exc.__class__.__name__})
        raise ValidationError("Não foi possível falar com o Mercado Pago agora. Tente de novo em instantes.") from exc
    if result.get("status") != 200 or not isinstance(result.get("response"), dict):
        raise ValidationError({"access_token": "O Mercado Pago recusou este Access Token. Confira se copiou o token inteiro."})  # nosec B105

    profile = result["response"]
    label = str(profile.get("nickname") or profile.get("email") or profile.get("id") or "")[:160]
    with transaction.atomic():
        if account is None:
            account = PaymentGatewayAccount(organization=organization)
        account.provider = PaymentGatewayAccount.Provider.MERCADO_PAGO
        account.access_token = token
        if webhook_secret is not None:
            account.webhook_secret = webhook_secret.strip()
        account.account_id = str(profile.get("id") or "")[:40]
        account.account_label = label
        account.is_active = True
        account.connected_by = actor
        account.connected_at = timezone.now()
        account.save()
    return account


def disconnect(*, organization) -> None:
    PaymentGatewayAccount.objects.filter(organization=organization).update(
        access_token="",  # nosec B106
        webhook_secret="",
        is_active=False,
        updated_at=timezone.now(),
    )


# --- Link para o paciente ---------------------------------------------------


def _check_chargeable(financial_transaction: FinancialTransaction) -> None:
    if financial_transaction.transaction_type != FinancialTransaction.TransactionType.INCOME:
        raise ValidationError("Só receitas podem ser pagas online.")
    if financial_transaction.patient_id is None:
        raise ValidationError("Associe a cobrança a um paciente para gerar o link de pagamento.")
    if not financial_transaction.can_pay() or financial_transaction.outstanding_amount <= 0:
        raise ValidationError("Esta cobrança não tem valor em aberto.")


def charge_title(financial_transaction: FinancialTransaction) -> str:
    """Descrição administrativa, sem conteúdo clínico."""

    appointment = getattr(financial_transaction, "appointment", None)
    if appointment is not None and appointment.start_time:
        return f"Sessão de {timezone.localtime(appointment.start_time):%d/%m/%Y}"
    if financial_transaction.category == FinancialTransaction.Category.SUBSCRIPTION:
        return "Mensalidade"
    return financial_transaction.get_category_display()


def issue_payment_link(*, financial_transaction: FinancialTransaction, actor) -> dict[str, object]:
    from apps.communications.models import PublicCommunicationActionToken

    if active_account(financial_transaction.organization) is None:
        raise ValidationError("Conecte uma conta Mercado Pago em Financeiro → Recebimento online.")
    _check_chargeable(financial_transaction)
    token, raw = PublicCommunicationActionToken.issue(
        owner=financial_transaction.therapist,
        patient=financial_transaction.patient,
        purpose=PublicCommunicationActionToken.Purpose.PAYMENT,
        ttl_hours=PAYMENT_LINK_TTL_HOURS,
        metadata={"transaction_id": financial_transaction.pk},
    )
    link = f"{settings.FRONTEND_URL.rstrip('/')}/comunicacoes/acao/{raw}"
    patient = financial_transaction.patient
    return {
        "link": link,
        "expires_at": token.expires_at,
        "email_sent": _send_link_email(actor=actor, financial_transaction=financial_transaction, link=link),
        "patient_phone": patient.phone or "",
        "amount": str(financial_transaction.outstanding_amount),
    }


def _send_link_email(*, actor, financial_transaction: FinancialTransaction, link: str) -> bool:
    """Tenta enviar por e-mail; sem canal ativo, a equipe manda pelo WhatsApp."""

    from apps.communications.models import Communication
    from apps.communications.services.creation import create_communication

    patient = financial_transaction.patient
    if not (patient.email or "").strip():
        return False
    first_name = (patient.display_name or patient.full_name or "").split(" ")[0]
    body = (
        f"Olá, {first_name}.\n\n"
        f"Segue o link para pagar {charge_title(financial_transaction).lower()} "
        f"(R$ {financial_transaction.outstanding_amount:.2f}) pelo Mercado Pago, com Pix ou cartão:\n{link}\n\n"
        "Se já pagou, desconsidere esta mensagem."
    )
    try:
        with transaction.atomic():
            create_communication(
                owner=financial_transaction.therapist,
                created_by=actor,
                channel=Communication.Channel.EMAIL,
                category=Communication.Category.PATIENT_MESSAGE,
                organization=financial_transaction.organization,
                patient=patient,
                subject="Link para pagamento",
                body=body,
                idempotency_key=f"payment-link:{financial_transaction.pk}:{link[-12:]}",
                source_event="financial.payment_link",
                source_object_type=FinancialTransaction._meta.label,
                source_object_id=str(financial_transaction.pk),
            )
        return True
    except Exception as exc:  # canal desligado, limite do plano etc.: segue com o link
        logger.info("payment_link_email_skipped", extra={"reason": exc.__class__.__name__})
        return False


def transaction_for_token(token) -> FinancialTransaction | None:
    transaction_id = (token.metadata or {}).get("transaction_id")
    if not transaction_id:
        return None
    return (
        FinancialTransaction.objects.select_related("organization", "appointment", "patient", "therapist")
        .filter(pk=transaction_id, patient_id=token.patient_id)
        .first()
    )


def payment_page_payload(financial_transaction: FinancialTransaction) -> dict[str, object]:
    latest = financial_transaction.online_payments.order_by("-created_at").first()
    if financial_transaction.payment_status == FinancialTransaction.PaymentStatus.PAID:
        state = "paid"
    elif financial_transaction.payment_status in {
        FinancialTransaction.PaymentStatus.CANCELLED,
        FinancialTransaction.PaymentStatus.REFUNDED,
    }:
        state = "cancelled"
    elif latest is not None and latest.status == OnlinePayment.Status.PENDING:
        state = "processing"
    elif latest is not None and latest.status == OnlinePayment.Status.REJECTED:
        state = "rejected"
    else:
        state = "open"
    patient = financial_transaction.patient
    return {
        "title": charge_title(financial_transaction),
        "amount": str(financial_transaction.outstanding_amount if state != "paid" else financial_transaction.amount),
        "due_date": financial_transaction.due_date,
        "state": state,
        "patient_first_name": (patient.display_name or patient.full_name or "").split(" ")[0] if patient else "",
        "can_pay": state in {"open", "rejected"} and active_account(financial_transaction.organization) is not None,
    }


# --- Checkout ---------------------------------------------------------------


def _public_https(url: str) -> bool:
    parsed = urlparse(url)
    return parsed.scheme == "https" and (parsed.hostname or "") not in {"localhost", "127.0.0.1", "0.0.0.0"}  # nosec B104


def start_checkout(*, financial_transaction: FinancialTransaction) -> str:
    """Cria (ou reaproveita) a preferência e devolve o ``init_point``."""

    account = active_account(financial_transaction.organization)
    if account is None:
        raise ValidationError("O pagamento online não está disponível no momento. Fale com a clínica.")
    with transaction.atomic():
        current = FinancialTransaction.objects.select_for_update().get(pk=financial_transaction.pk)
        _check_chargeable(current)
        amount = current.outstanding_amount
        recent = (
            OnlinePayment.objects.filter(
                financial_transaction=current,
                status=OnlinePayment.Status.CREATED,
                amount=amount,
                created_at__gte=timezone.now() - timedelta(hours=PREFERENCE_REUSE_HOURS),
            )
            .exclude(checkout_url="")
            .first()
        )
        if recent is not None:
            return recent.checkout_url
        online = OnlinePayment.objects.create(
            organization=current.organization,
            financial_transaction=current,
            amount=amount,
        )

    # Sem o link pessoal do paciente: a página de volta o recupera do próprio navegador.
    return_url = f"{settings.FRONTEND_URL.rstrip('/')}/comunicacoes/pagamento"
    clinic = (current.organization.name or "").strip() or "Elo Terapêutico"
    body: dict[str, object] = {
        "items": [
            {
                "id": str(online.external_reference),
                "title": f"{clinic} · {charge_title(current)}"[:250],
                "quantity": 1,
                "unit_price": float(amount),
                "currency_id": "BRL",
            }
        ],
        "external_reference": str(online.external_reference),
        "back_urls": {"success": return_url, "failure": return_url, "pending": return_url},
        "statement_descriptor": clinic[:22],
    }
    # O Mercado Pago recusa auto_return com retorno em localhost/HTTP.
    if _public_https(return_url):
        body["auto_return"] = "approved"
    # Avisa este pagamento no nosso webhook mesmo sem cadastro no painel (só formato webhook, sem IPN).
    notification_url = webhook_url(account)
    if _public_https(notification_url):
        body["notification_url"] = f"{notification_url}?source_news=webhooks"
    try:
        result = _sdk(account.access_token).preference().create(body)
    except Exception as exc:
        online.delete()  # sem preferência, a tentativa não existe para o Mercado Pago
        logger.warning("mercadopago_preference_failed", extra={"reason": exc.__class__.__name__})
        raise ValidationError("Não foi possível abrir o pagamento agora. Tente de novo em instantes.") from exc
    response = result.get("response") or {}
    if result.get("status") not in {200, 201} or not response.get("init_point"):
        online.delete()
        logger.warning("mercadopago_preference_rejected", extra={"status": result.get("status")})
        raise ValidationError("Não foi possível abrir o pagamento agora. Tente de novo em instantes.")
    online.preference_id = str(response.get("id") or "")[:80]
    online.checkout_url = str(response["init_point"])
    online.save(update_fields=["preference_id", "checkout_url", "updated_at"])
    return online.checkout_url


# --- Conciliação ------------------------------------------------------------


def _payment_method(payment: dict) -> str:
    method = str(payment.get("payment_method_id") or "")
    kind = str(payment.get("payment_type_id") or "")
    if method == "pix":
        return FinancialTransaction.PaymentMethod.PIX
    if kind == "credit_card":
        return FinancialTransaction.PaymentMethod.CREDIT_CARD
    if kind in {"debit_card", "prepaid_card"}:
        return FinancialTransaction.PaymentMethod.DEBIT_CARD
    if kind == "ticket":
        return FinancialTransaction.PaymentMethod.BOLETO
    return FinancialTransaction.PaymentMethod.PAYMENT_LINK


def _parse_datetime(value) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value))
    except ValueError:
        return None


def apply_provider_payment(account: PaymentGatewayAccount, payment: dict) -> OnlinePayment | None:
    """Aplica um pagamento lido da API do Mercado Pago. Idempotente."""

    from apps.communications.services.system_notifications import notify_online_payment_excess
    from apps.finances.services.payments import register_payment

    reference = str(payment.get("external_reference") or "")
    collector = str(payment.get("collector_id") or "")
    if account.account_id and collector and collector != account.account_id:
        logger.warning("mercadopago_payment_other_collector")
        return None
    with transaction.atomic():
        online = (
            OnlinePayment.objects.select_for_update()
            .filter(organization=account.organization, external_reference=_uuid_or_none(reference))
            .first()
        )
        if online is None:
            return None
        provider_status = str(payment.get("status") or "")
        new_status = _STATUS_MAP.get(provider_status, OnlinePayment.Status.PENDING)
        previous_status = online.status
        # Um pagamento recusado depois de outro aprovado não desfaz a baixa.
        if not (online.status == OnlinePayment.Status.APPROVED and new_status == OnlinePayment.Status.REJECTED):
            online.status = new_status
        online.provider_payment_id = str(payment.get("id") or online.provider_payment_id)[:40]
        online.status_detail = str(payment.get("status_detail") or "")[:80]
        online.payment_type = str(payment.get("payment_method_id") or payment.get("payment_type_id") or "")[:30]
        fields = ["status", "provider_payment_id", "status_detail", "payment_type", "updated_at"]
        if new_status == OnlinePayment.Status.APPROVED and online.applied_at is None:
            if str(payment.get("currency_id") or "BRL") != "BRL":
                logger.warning("mercadopago_payment_currency_mismatch")
                online.save(update_fields=fields)
                return online
            current = FinancialTransaction.objects.select_for_update().get(pk=online.financial_transaction_id)
            try:
                received = Decimal(str(payment.get("transaction_amount")))
            except (InvalidOperation, TypeError):
                received = Decimal("0")
            # A cobrança pode ter recebido outro pagamento (ou sido cancelada) depois do link.
            amount = min(received, current.outstanding_amount) if current.can_pay() else Decimal("0")
            if amount > 0:
                register_payment(
                    financial_transaction=current,
                    payment_method=_payment_method(payment),
                    paid_at=_parse_datetime(payment.get("date_approved")) or timezone.now(),
                    amount=amount,
                    actor=None,
                )
            online.applied_at = timezone.now()
            fields.append("applied_at")
            excess = received - amount
            if excess > 0:
                online.excess_amount = excess
                fields.append("excess_amount")
                logger.info("mercadopago_payment_excess")
                transaction.on_commit(lambda: notify_online_payment_excess(online_payment=online, amount=excess))
        elif online.applied_at is not None:
            fields += _apply_reversal(online, payment, previous_status)
        online.save(update_fields=fields)
        return online


_REVERSED = {OnlinePayment.Status.REFUNDED, OnlinePayment.Status.CHARGED_BACK}


def _money_or_zero(value) -> Decimal:
    try:
        return Decimal(str(value or 0))
    except (InvalidOperation, TypeError):
        return Decimal("0")


def _apply_reversal(online: OnlinePayment, payment: dict, previous_status: str) -> list[str]:
    """Estorno, contestação ou estorno parcial de um pagamento que já deu baixa.

    Só reverte a cobrança sozinho quando ela foi quitada inteira por este pagamento;
    em qualquer outro caso avisa a equipe e deixa a decisão no Financeiro.
    Roda dentro da transação de ``apply_provider_payment`` (linha já travada).
    """

    from apps.communications.services.system_notifications import notify_online_payment_reversed
    from apps.finances.services.refunds import refund_transaction

    fields: list[str] = []
    refunded = _money_or_zero(payment.get("transaction_amount_refunded"))
    if refunded != online.refunded_amount:
        online.refunded_amount = refunded
        fields.append("refunded_amount")

    kind = ""
    amount = online.amount
    reverted = False
    if online.status in _REVERSED and previous_status not in _REVERSED:
        kind = "refunded" if online.status == OnlinePayment.Status.REFUNDED else "charged_back"
        current = FinancialTransaction.objects.select_for_update().get(pk=online.financial_transaction_id)
        # O que foi pago a mais não entrou na cobrança: não conta como quitado por este pagamento.
        if current.can_refund() and current.paid_amount <= online.amount - online.excess_amount:
            refund_transaction(financial_transaction=current)
            reverted = True
    elif online.status == OnlinePayment.Status.DISPUTED and previous_status != OnlinePayment.Status.DISPUTED:
        kind = "disputed"
    elif online.status == OnlinePayment.Status.APPROVED and "refunded_amount" in fields and refunded > 0:
        kind, amount = "partially_refunded", refunded

    if kind:
        logger.info("mercadopago_payment_reversal", extra={"kind": kind, "reverted": reverted})
        transaction.on_commit(
            lambda: notify_online_payment_reversed(online_payment=online, kind=kind, amount=amount, reverted=reverted)
        )
    return fields


def _uuid_or_none(value: str):
    import uuid

    try:
        return uuid.UUID(value)
    except (ValueError, TypeError):
        return None


def sync_transaction(financial_transaction: FinancialTransaction) -> None:
    """Busca na API os pagamentos das tentativas abertas desta cobrança."""

    account = active_account(financial_transaction.organization)
    if account is None:
        return
    open_attempts = financial_transaction.online_payments.filter(
        status__in=[OnlinePayment.Status.CREATED, OnlinePayment.Status.PENDING],
        applied_at__isnull=True,
    )[:5]
    sdk = None
    for attempt in open_attempts:
        sdk = sdk or _sdk(account.access_token)
        try:
            result = sdk.payment().search({"external_reference": str(attempt.external_reference)})
        except Exception as exc:
            logger.info("mercadopago_sync_failed", extra={"reason": exc.__class__.__name__})
            return
        results = ((result.get("response") or {}).get("results") or []) if result.get("status") == 200 else []
        # Aprovado primeiro; senão, o mais recente.
        results.sort(key=lambda item: (item.get("status") == "approved", str(item.get("date_created") or "")), reverse=True)
        if results:
            apply_provider_payment(account, results[0])


def reconcile_open_payments(*, max_age_hours: int = 48, limit: int = 50) -> int:
    """Rede de segurança sem webhook: confere no Mercado Pago as tentativas recentes em aberto.

    Só olha tentativas em que o paciente chegou a abrir o checkout (``checkout_url``) nas
    últimas ``max_age_hours``; cada cobrança é conferida uma vez por rodada.
    """

    since = timezone.now() - timedelta(hours=max_age_hours)
    transaction_ids = list(
        OnlinePayment.objects.filter(
            status__in=[OnlinePayment.Status.CREATED, OnlinePayment.Status.PENDING],
            applied_at__isnull=True,
            created_at__gte=since,
        )
        .exclude(checkout_url="")
        .order_by("-created_at")
        .values_list("financial_transaction_id", flat=True)
        .distinct()[:limit]
    )
    checked = 0
    for current in FinancialTransaction.objects.filter(pk__in=transaction_ids).select_related("organization"):
        try:
            sync_transaction(current)
        except Exception as exc:  # uma cobrança com problema não para as outras
            logger.info("mercadopago_reconcile_failed", extra={"reason": exc.__class__.__name__})
            continue
        checked += 1
    return checked


def reconcile_reversals(*, max_age_days: int = 90, limit: int = 100) -> int:
    """Relê pagamentos que já deram baixa para achar estornos e contestações sem webhook.

    Confere primeiro os que estão há mais tempo sem atualização (``updated_at``), então
    rodadas seguidas percorrem todos os pagamentos da janela.
    """

    since = timezone.now() - timedelta(days=max_age_days)
    attempts = (
        OnlinePayment.objects.filter(
            applied_at__isnull=False,
            applied_at__gte=since,
            status__in=[OnlinePayment.Status.APPROVED, OnlinePayment.Status.DISPUTED],
        )
        .exclude(provider_payment_id="")
        .select_related("organization")
        .order_by("updated_at")[:limit]
    )
    checked = 0
    sdks: dict = {}
    for attempt in attempts:
        account = active_account(attempt.organization)
        if account is None or not attempt.provider_payment_id.isdigit():
            continue
        try:
            sdk = sdks.setdefault(account.pk, _sdk(account.access_token))
            result = sdk.payment().get(attempt.provider_payment_id)
            if result.get("status") == 200 and isinstance(result.get("response"), dict):
                apply_provider_payment(account, result["response"])
        except Exception as exc:  # um pagamento com problema não para os outros
            logger.info("mercadopago_reversal_check_failed", extra={"reason": exc.__class__.__name__})
            continue
        checked += 1
    return checked


def handle_webhook(*, webhook_key: str, query: dict, body: dict, headers) -> None:
    """Webhook do Mercado Pago. O corpo só diz *qual* pagamento olhar."""

    account = PaymentGatewayAccount.objects.filter(webhook_key=webhook_key, is_active=True).first()
    if account is None or not account.access_token:
        raise PermissionDenied("Webhook desconhecido.")
    data = body.get("data") if isinstance(body.get("data"), dict) else {}
    data_id = str(query.get("data.id") or query.get("id") or data.get("id") or "")
    topic = str(query.get("type") or query.get("topic") or body.get("type") or body.get("topic") or "")
    if account.webhook_secret:
        from mercadopago.webhook.validator import InvalidWebhookSignatureError, WebhookSignatureValidator

        try:
            WebhookSignatureValidator.validate(
                headers.get("x-signature"),
                headers.get("x-request-id"),
                data_id or None,
                account.webhook_secret,
                tolerance_seconds=WEBHOOK_TOLERANCE_SECONDS,
            )
        except InvalidWebhookSignatureError as exc:
            raise PermissionDenied("Assinatura inválida.") from exc
    if topic != "payment" or not data_id.isdigit():
        return
    try:
        result = _sdk(account.access_token).payment().get(data_id)
    except Exception as exc:
        logger.info("mercadopago_webhook_fetch_failed", extra={"reason": exc.__class__.__name__})
        raise
    if result.get("status") == 200 and isinstance(result.get("response"), dict):
        apply_provider_payment(account, result["response"])
