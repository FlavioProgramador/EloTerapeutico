"""Rotas públicas do financeiro: webhook do Mercado Pago (sem sessão)."""

from django.urls import path

from apps.finances.api.v1.views.online_payments import MercadoPagoWebhookView

urlpatterns = [
    path(
        "mercadopago/<str:webhook_key>/",
        MercadoPagoWebhookView.as_view(),
        name="mercadopago-webhook",
    ),
]
