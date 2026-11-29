"""Views públicas da API financeira."""

from .appointment_charges import AppointmentChargeActionsMixin
from .exports import TransactionExportActionsMixin
from .financial_transactions import FinancialTransactionViewSetBase
from .monthly_subscriptions import MonthlySubscriptionActionsMixin
from .online_payments import OnlinePaymentActionsMixin
from .payments import PaymentActionsMixin
from .receipts import CarneLeaoFileView, CarneLeaoPreviewView, ReceiptActionsMixin
from .states import TransactionStateActionsMixin
from .summaries import FinancialSummaryActionsMixin
from .unbilled_appointments import UnbilledAppointmentActionsMixin


class FinancialTransactionViewSet(
    FinancialSummaryActionsMixin,
    AppointmentChargeActionsMixin,
    MonthlySubscriptionActionsMixin,
    PaymentActionsMixin,
    OnlinePaymentActionsMixin,
    TransactionStateActionsMixin,
    ReceiptActionsMixin,
    UnbilledAppointmentActionsMixin,
    TransactionExportActionsMixin,
    FinancialTransactionViewSetBase,
):
    """Composição pública dos recursos financeiros versionados."""


TransactionViewSet = FinancialTransactionViewSet

__all__ = ["CarneLeaoFileView", "CarneLeaoPreviewView", "FinancialTransactionViewSet", "TransactionViewSet"]
