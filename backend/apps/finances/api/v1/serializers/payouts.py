"""Serializers dos repasses."""

from __future__ import annotations

from datetime import date

from rest_framework import serializers

from apps.finances.models import PayoutClosing, PayoutItem, PayoutRule, PayoutSettings
from apps.finances.selectors.payouts import rule_targets


class MonthField(serializers.Field):
    """Mês no formato AAAA-MM; vira o primeiro dia do mês."""

    default_error_messages = {"invalid": "Informe o mês no formato AAAA-MM."}

    def to_internal_value(self, data):
        try:
            year, month = str(data).split("-")
            if len(year) != 4 or len(month) != 2:
                raise ValueError
            value = date(int(year), int(month), 1)
        except ValueError:
            self.fail("invalid")
        if not 2000 <= value.year <= 2100:
            self.fail("invalid")
        return value

    def to_representation(self, value):
        return f"{value:%Y-%m}"


class PayoutMonthSerializer(serializers.Serializer):
    month = MonthField()


class PayoutGenerateSerializer(PayoutMonthSerializer):
    therapist = serializers.IntegerField(min_value=1, required=False)


class PayoutConfirmSerializer(serializers.Serializer):
    due_date = serializers.DateField()


class PayoutRuleSerializer(serializers.ModelSerializer):
    therapist_name = serializers.CharField(source="therapist.full_name", read_only=True, default="")
    patient_name = serializers.CharField(source="patient.display_name", read_only=True, default="")
    insurance_name = serializers.CharField(source="insurance.name", read_only=True, default="")
    service_type_name = serializers.CharField(source="service_type.name", read_only=True, default="")

    class Meta:
        model = PayoutRule
        fields = [
            "id",
            "therapist",
            "therapist_name",
            "patient",
            "patient_name",
            "insurance",
            "insurance_name",
            "service_type",
            "service_type_name",
            "kind",
            "value",
        ]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        for name, queryset in rule_targets(getattr(request, "organization", None)).items():
            self.fields[name].queryset = queryset


class PayoutItemSerializer(serializers.ModelSerializer):
    patient_name = serializers.CharField(source="patient.display_name", read_only=True, default="Paciente removido")

    class Meta:
        model = PayoutItem
        fields = ["id", "session_at", "patient_name", "type_label", "base_value", "rule_label", "kind", "rate", "amount"]


class PayoutClosingSerializer(serializers.ModelSerializer):
    therapist_name = serializers.CharField(source="therapist.full_name", read_only=True)
    month = MonthField(read_only=True)
    sessions = serializers.IntegerField(read_only=True)
    expense_status = serializers.SerializerMethodField()
    due_date = serializers.DateField(source="expense.due_date", read_only=True, default=None)

    class Meta:
        model = PayoutClosing
        fields = [
            "id",
            "therapist",
            "therapist_name",
            "month",
            "status",
            "sessions",
            "total",
            "expense_status",
            "due_date",
            "confirmed_at",
        ]

    def get_expense_status(self, obj) -> str:
        """Situação da despesa: vazia no rascunho, ``deleted`` se alguém a excluiu."""

        if obj.status != PayoutClosing.Status.CONFIRMED:
            return ""
        if obj.expense is None:
            return "deleted"
        return "overdue" if obj.expense.is_overdue else obj.expense.payment_status


class PayoutSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = PayoutSettings
        fields = ["auto_draft", "draft_day"]
