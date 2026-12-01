"""Cada recebimento de uma cobrança, no dia e na forma em que aconteceu."""

from django.core.validators import MinValueValidator
from django.db import models

from .financial_transactions import FinancialTransaction


class PaymentReceipt(models.Model):
    """Parte paga de um lançamento.

    ``FinancialTransaction`` guarda o total pago e só a data do último pagamento;
    sem isto, parcelas de dias diferentes pareciam todas do último dia.
    Lançamento pago antes desta tabela não tem linhas: vale o total do lançamento.
    """

    financial_transaction = models.ForeignKey(FinancialTransaction, on_delete=models.CASCADE, related_name="receipts")
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(0)])
    payment_method = models.CharField(max_length=20, choices=FinancialTransaction.PaymentMethod.choices)
    paid_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["paid_at", "pk"]
        indexes = [models.Index(fields=["financial_transaction", "paid_at"], name="fin_receipt_tx_paid_idx")]
        constraints = [models.CheckConstraint(condition=models.Q(amount__gt=0), name="fin_receipt_amount_positive")]
        verbose_name = "Recebimento"
        verbose_name_plural = "Recebimentos"

    def __str__(self) -> str:
        return f"Recebimento #{self.pk}"
