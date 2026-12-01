"""Recebimento online das cobranças (Checkout Pro do Mercado Pago).

Cada organização conecta a própria conta: o dinheiro cai direto nela, sem
passar pelo Elo. O Access Token fica criptografado e nunca volta pela API.
"""

from __future__ import annotations

import secrets
import uuid

from django.conf import settings
from django.db import models

from apps.core.fields.encrypted import EncryptedTextField


def _new_webhook_key() -> str:
    return secrets.token_urlsafe(24)


class PaymentGatewayAccount(models.Model):
    class Provider(models.TextChoices):
        MERCADO_PAGO = "mercadopago", "Mercado Pago"

    organization = models.OneToOneField(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="payment_gateway",
    )
    provider = models.CharField(max_length=20, choices=Provider.choices, default=Provider.MERCADO_PAGO)
    access_token = EncryptedTextField(blank=True)
    webhook_secret = EncryptedTextField(blank=True)
    # Parte secreta da URL do webhook: identifica a conta sem expor o id da organização.
    webhook_key = models.CharField(max_length=64, unique=True, default=_new_webhook_key)
    account_id = models.CharField(max_length=40, blank=True)
    account_label = models.CharField(max_length=160, blank=True)
    is_active = models.BooleanField(default=False)
    connected_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )
    connected_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Conta de recebimento online"
        verbose_name_plural = "Contas de recebimento online"

    def __str__(self) -> str:
        return f"{self.get_provider_display()} · {self.account_label or 'sem conta'}"


class OnlinePayment(models.Model):
    """Uma tentativa de pagamento online de uma cobrança."""

    class Status(models.TextChoices):
        CREATED = "created", "Aguardando o paciente"
        PENDING = "pending", "Em processamento"
        APPROVED = "approved", "Aprovado"
        REJECTED = "rejected", "Recusado"
        CANCELLED = "cancelled", "Cancelado"
        REFUNDED = "refunded", "Estornado"
        DISPUTED = "disputed", "Em contestação"
        CHARGED_BACK = "charged_back", "Contestação perdida"

    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.PROTECT,
        related_name="online_payments",
    )
    financial_transaction = models.ForeignKey(
        "financeiro.FinancialTransaction",
        on_delete=models.CASCADE,
        related_name="online_payments",
    )
    provider = models.CharField(
        max_length=20,
        choices=PaymentGatewayAccount.Provider.choices,
        default=PaymentGatewayAccount.Provider.MERCADO_PAGO,
    )
    # Âncora de conciliação enviada ao provedor (external_reference).
    external_reference = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)
    preference_id = models.CharField(max_length=80, blank=True)
    checkout_url = models.URLField(max_length=500, blank=True)
    provider_payment_id = models.CharField(max_length=40, blank=True, db_index=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.CREATED)
    status_detail = models.CharField(max_length=80, blank=True)
    payment_type = models.CharField(max_length=30, blank=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    # Quando o valor entrou na cobrança (baixa). Garante que a baixa ocorre uma vez só.
    applied_at = models.DateTimeField(null=True, blank=True)
    # Quanto o Mercado Pago já devolveu ao pagador (estornos parciais ou total).
    refunded_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    # Quanto o pagador pagou além do que faltava na cobrança (a clínica precisa devolver).
    excess_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["financial_transaction", "-created_at"], name="online_payment_tx_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.external_reference} · {self.status}"
