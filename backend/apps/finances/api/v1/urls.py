"""Rotas canônicas da API financeira v1."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.finances.api.v1.views import CarneLeaoFileView, CarneLeaoPreviewView, FinancialTransactionViewSet
from apps.finances.api.v1.views.online_payments import PaymentGatewayView

router = DefaultRouter()
router.register(r"", FinancialTransactionViewSet, basename="transaction")

urlpatterns = [
    # Antes do router: senão "payment-gateway" seria lido como id de transação.
    path("payment-gateway/", PaymentGatewayView.as_view(), name="payment-gateway"),
    path("carne-leao/", CarneLeaoPreviewView.as_view(), name="carne-leao-preview"),
    path("carne-leao/file/", CarneLeaoFileView.as_view(), name="carne-leao-file"),
    path("", include(router.urls)),
]
