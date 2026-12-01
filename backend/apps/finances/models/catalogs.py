"""Cadastros do financeiro: categorias de despesa e fornecedores."""

from __future__ import annotations

from django.core.validators import RegexValidator
from django.db import models

from apps.core.fields import EncryptedTextField


class ExpenseCategory(models.Model):
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="expense_categories"
    )
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=160, blank=True)
    color = models.CharField(max_length=7, default="#64748B", validators=[RegexValidator(r"^#[0-9A-Fa-f]{6}$")])
    # Código histórico gravado na transação; relatórios continuam usando-o.
    kind = models.CharField(max_length=20, default="other")
    is_system = models.BooleanField(default=False, editable=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Categoria de despesa"
        verbose_name_plural = "Categorias de despesa"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "name"], name="expense_category_org_name_uniq"),
        ]

    def __str__(self) -> str:
        return self.name


class Supplier(models.Model):
    class PixKeyType(models.TextChoices):
        CPF = "cpf", "CPF"
        CNPJ = "cnpj", "CNPJ"
        EMAIL = "email", "E-mail"
        PHONE = "phone", "Telefone"
        RANDOM = "random", "Chave aleatória"

    class BankAccountType(models.TextChoices):
        CHECKING = "checking", "Corrente"
        SAVINGS = "savings", "Poupança"
        PAYMENT = "payment", "Pagamento"

    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="suppliers"
    )
    name = models.CharField(max_length=160)
    document = models.CharField(max_length=32, blank=True)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=24, blank=True)
    contact_name = models.CharField(max_length=120, blank=True)
    notes = models.CharField(max_length=500, blank=True)
    category = models.ForeignKey(
        ExpenseCategory, null=True, blank=True, on_delete=models.SET_NULL, related_name="suppliers"
    )

    # Sensíveis: criptografados e nunca registrados em logs ou auditoria.
    pix_key_type = models.CharField(max_length=10, choices=PixKeyType.choices, blank=True)
    pix_key = EncryptedTextField(blank=True)
    bank_code = models.CharField(max_length=3, blank=True)
    bank_name = models.CharField(max_length=80, blank=True)
    bank_agency = EncryptedTextField(blank=True)
    bank_account = EncryptedTextField(blank=True)
    bank_account_type = models.CharField(max_length=10, choices=BankAccountType.choices, blank=True)
    account_holder_name = models.CharField(max_length=160, blank=True)
    account_holder_document = EncryptedTextField(blank=True)
    payment_instructions = models.TextField(blank=True)

    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Fornecedor"
        verbose_name_plural = "Fornecedores"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["organization", "name"], name="supplier_org_name_uniq"),
        ]

    def __str__(self) -> str:
        return self.name
