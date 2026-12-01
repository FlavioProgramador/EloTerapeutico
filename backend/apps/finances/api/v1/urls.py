"""Rotas canônicas da API financeira v1."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter, SimpleRouter

from apps.finances.api.v1.views import CarneLeaoFileView, CarneLeaoPreviewView, FinancialTransactionViewSet
from apps.finances.api.v1.views.catalogs import ExpenseCategoryViewSet, SupplierViewSet
from apps.finances.api.v1.views.fiscal import (
    CarneLeaoConfirmView,
    FiscalSettingsView,
    InvoiceExportView,
    InvoiceFileView,
    InvoiceMonthView,
    InvoiceView,
    ReceitaSaudeView,
)
from apps.finances.api.v1.views.online_payments import PaymentGatewayView
from apps.finances.api.v1.views.payouts import (
    PayoutClosingView,
    PayoutConfirmView,
    PayoutGenerateView,
    PayoutMonthView,
    PayoutReopenView,
    PayoutRuleDetailView,
    PayoutRulesView,
    PayoutSettingsView,
)

router = DefaultRouter()
catalogs = SimpleRouter()
catalogs.register(r"expense-categories", ExpenseCategoryViewSet, basename="expense-category")
catalogs.register(r"suppliers", SupplierViewSet, basename="supplier")

router.register(r"", FinancialTransactionViewSet, basename="transaction")

urlpatterns = [
    # Antes do router: senão "payment-gateway" seria lido como id de transação.
    path("payment-gateway/", PaymentGatewayView.as_view(), name="payment-gateway"),
    path("carne-leao/", CarneLeaoPreviewView.as_view(), name="carne-leao-preview"),
    path("carne-leao/file/", CarneLeaoFileView.as_view(), name="carne-leao-file"),
    path("carne-leao/confirm/", CarneLeaoConfirmView.as_view(), name="carne-leao-confirm"),
    path("receita-saude/", ReceitaSaudeView.as_view(), name="receita-saude"),
    path("invoices/", InvoiceMonthView.as_view(), name="invoices"),
    path("invoices/settings/", FiscalSettingsView.as_view(), name="invoice-settings"),
    path("invoices/export/", InvoiceExportView.as_view(), name="invoice-export"),
    path("invoices/<int:pk>/", InvoiceView.as_view(), name="invoice"),
    path("invoices/<int:pk>/file/", InvoiceFileView.as_view(), name="invoice-file"),
    path("payouts/", PayoutMonthView.as_view(), name="payouts"),
    path("payouts/generate/", PayoutGenerateView.as_view(), name="payouts-generate"),
    path("payouts/<int:pk>/", PayoutClosingView.as_view(), name="payout-closing"),
    path("payouts/<int:pk>/confirm/", PayoutConfirmView.as_view(), name="payout-confirm"),
    path("payouts/<int:pk>/reopen/", PayoutReopenView.as_view(), name="payout-reopen"),
    path("payout-rules/", PayoutRulesView.as_view(), name="payout-rules"),
    path("payout-rules/settings/", PayoutSettingsView.as_view(), name="payout-settings"),
    path("payout-rules/<int:pk>/", PayoutRuleDetailView.as_view(), name="payout-rule"),
    path("", include(catalogs.urls)),
    path("", include(router.urls)),
]
