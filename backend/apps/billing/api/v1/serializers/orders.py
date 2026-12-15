from __future__ import annotations

from rest_framework import serializers

from apps.billing.models import BillingOrder, Payment

from .catalog import PlanPriceSerializer


class BillingOrderSerializer(serializers.ModelSerializer):
    plan_price = PlanPriceSerializer(read_only=True)
    paid_installments = serializers.SerializerMethodField()
    next_due_date = serializers.SerializerMethodField()

    class Meta:
        model = BillingOrder
        fields = [
            "public_id",
            "status",
            "billing_model",
            "billing_interval",
            "currency",
            "total_amount",
            "discount_amount",
            "installment_count",
            "installment_amount_estimate",
            "paid_installments",
            "next_due_date",
            "plan_price",
            "confirmed_at",
            "created_at",
            "updated_at",
        ]

    def get_paid_installments(self, obj):
        # Lê os pagamentos já carregados: filtrar no banco custava uma consulta por pedido.
        paid = {Payment.Status.CONFIRMED, Payment.Status.RECEIVED}
        return sum(payment.status in paid for payment in obj.payments.all())

    def get_next_due_date(self, obj):
        open_statuses = {Payment.Status.PENDING, Payment.Status.OVERDUE}
        due_dates = (
            payment.due_date for payment in obj.payments.all() if payment.status in open_statuses
        )
        return min((due_date for due_date in due_dates if due_date), default=None)
