# ruff: noqa: F811 - a fixture "clinic" vem do módulo de notificações e é usada como parâmetro.
"""Pagamento online (Checkout Pro do Mercado Pago), com o SDK simulado."""

from __future__ import annotations

import hashlib
import hmac
import time
from datetime import timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.tests.test_system_notifications import (  # noqa: F401 - fixture
    add_member,
    client_for,
    clinic,
    make_user,
)
from apps.finances.models import FinancialTransaction, OnlinePayment, PaymentGatewayAccount
from apps.organizations.models import OrganizationMembership

pytestmark = pytest.mark.django_db
GATEWAY = "/api/v1/finances/payment-gateway/"
PUBLIC = "/api/v1/public/communications/actions/"
FAKE_TOKEN = "APP_USR-0000-ficticio"
SELLER_ID = "123456"


class FakeSDK:
    """Respostas no formato do SDK oficial: {"status": int, "response": ...}."""

    def __init__(self, *, user_status=200, payments=None):
        self.user_status = user_status
        self.payments = payments or []
        self.preferences: list[dict] = []

    def user(self):
        sdk = self

        class _User:
            def get(self):
                if sdk.user_status != 200:
                    return {"status": sdk.user_status, "response": {"message": "invalid"}}
                return {"status": 200, "response": {"id": int(SELLER_ID), "nickname": "CLINICA.TESTE"}}

        return _User()

    def preference(self):
        sdk = self

        class _Preference:
            def create(self, body):
                sdk.preferences.append(body)
                return {"status": 201, "response": {"id": f"pref-{len(sdk.preferences)}", "init_point": "https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=x"}}

        return _Preference()

    def payment(self):
        sdk = self

        class _Payment:
            def search(self, filters):
                ref = filters.get("external_reference")
                found = [p for p in sdk.payments if p["external_reference"] == ref]
                return {"status": 200, "response": {"results": found}}

            def get(self, payment_id):
                for item in sdk.payments:
                    if str(item["id"]) == str(payment_id):
                        return {"status": 200, "response": item}
                return {"status": 404, "response": None}

        return _Payment()


def _approved(reference: str, amount="150.00", payment_id=987, collector=SELLER_ID):
    return {
        "id": payment_id,
        "status": "approved",
        "status_detail": "accredited",
        "external_reference": reference,
        "transaction_amount": float(amount),
        "currency_id": "BRL",
        "payment_method_id": "pix",
        "payment_type_id": "bank_transfer",
        "collector_id": int(collector),
        "date_approved": timezone.now().isoformat(),
    }


@pytest.fixture
def owner(clinic):
    user = make_user("dona.clinica@example.test", "Dona Fictícia")
    add_member(clinic["organization"], user, OrganizationMembership.Role.OWNER, default=True)
    return user


@pytest.fixture
def charge(clinic):
    return FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SESSION,
        amount=Decimal("150.00"),
        payment_status=FinancialTransaction.PaymentStatus.PENDING,
        due_date=(timezone.now() + timedelta(days=3)).date(),
    )


def _connect(clinic, owner, fake):
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        response = client_for(owner, clinic["organization"]).put(
            GATEWAY, {"access_token": FAKE_TOKEN, "webhook_secret": "segredo-ficticio"}, format="json"
        )
    assert response.status_code == 200, response.content
    return response


def _issue_link(clinic, charge):
    response = client_for(clinic["therapist"], clinic["organization"]).post(f"/api/v1/finances/{charge.pk}/payment-link/")
    assert response.status_code == 201, response.content
    return response.json()["link"].rsplit("/", 1)[-1]


def test_connect_validates_token_and_never_returns_it(clinic, owner):
    fake = FakeSDK()
    data = _connect(clinic, owner, fake).json()
    assert data["connected"] is True
    assert data["account_label"] == "CLINICA.TESTE"
    assert data["has_webhook_secret"] is True
    assert FAKE_TOKEN not in str(data)
    account = PaymentGatewayAccount.objects.get(organization=clinic["organization"])
    assert account.access_token == FAKE_TOKEN
    assert account.account_id == SELLER_ID


def test_connect_rejects_refused_token_and_requires_owner(clinic, owner):
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=FakeSDK(user_status=401)):
        refused = client_for(owner, clinic["organization"]).put(GATEWAY, {"access_token": FAKE_TOKEN}, format="json")
    assert refused.status_code == 400
    assert not PaymentGatewayAccount.objects.filter(organization=clinic["organization"], is_active=True).exists()

    # Terapeuta comum vê o estado, mas não conecta; a recepção nem vê.
    therapist = client_for(clinic["therapist"], clinic["organization"])
    assert therapist.get(GATEWAY).status_code == 200
    assert therapist.put(GATEWAY, {"access_token": FAKE_TOKEN}, format="json").status_code == 403
    assert client_for(clinic["receptionist"], clinic["organization"]).get(GATEWAY).status_code == 403


def test_link_requires_connected_account_and_open_amount(clinic, charge):
    client = client_for(clinic["therapist"], clinic["organization"])
    assert client.post(f"/api/v1/finances/{charge.pk}/payment-link/").status_code == 400


def test_patient_pays_and_return_confirms_from_api(clinic, owner, charge, settings):
    settings.BACKEND_PUBLIC_URL = ""
    fake = FakeSDK()
    _connect(clinic, owner, fake)
    token = _issue_link(clinic, charge)
    public = APIClient()

    page = public.get(f"{PUBLIC}{token}/").json()
    assert page["purpose"] == "payment"
    assert page["payment"]["state"] == "open"
    assert page["payment"]["amount"] == "150.00"
    assert page["payment"]["can_pay"] is True

    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        started = public.post(f"{PUBLIC}{token}/pay/")
        assert started.status_code == 200, started.content
        assert started.json()["checkout_url"].startswith("https://www.mercadopago.com.br/")
        # Valor vem do servidor; retorno local não liga auto_return.
        body = fake.preferences[0]
        assert body["items"][0]["unit_price"] == 150.0
        assert body["items"][0]["currency_id"] == "BRL"
        assert "auto_return" not in body
        assert "notification_url" not in body
        assert "sandbox_init_point" not in str(started.json())
        # Nenhum dado do paciente vai para o Mercado Pago (título administrativo, sem payer).
        assert "payer" not in body
        patient = clinic["patient"]
        for value in {patient.full_name, patient.email, patient.phone} - {"", None}:
            assert value not in str(body)
        # O link pessoal vale 30 dias: não pode ir no endereço de volta.
        assert token not in str(body)
        assert body["back_urls"]["success"].endswith("/comunicacoes/pagamento")

        attempt = OnlinePayment.objects.get(financial_transaction=charge)
        fake.payments.append(_approved(str(attempt.external_reference)))
        back = public.post(f"{PUBLIC}{token}/payment-status/")
        assert back.json()["payment"]["state"] == "paid"
        # Repetir a conferência não dá baixa duas vezes.
        public.post(f"{PUBLIC}{token}/payment-status/")

    charge.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    assert charge.paid_amount == Decimal("150.00")
    assert charge.payment_method == FinancialTransaction.PaymentMethod.PIX
    attempt.refresh_from_db()
    assert attempt.status == OnlinePayment.Status.APPROVED
    assert attempt.applied_at is not None


def _signed_headers(secret: str, data_id: str, request_id="req-1"):
    ts = str(int(time.time()))
    manifest = f"id:{data_id};request-id:{request_id};ts:{ts};"
    digest = hmac.new(secret.encode(), manifest.encode(), hashlib.sha256).hexdigest()
    return {"HTTP_X_SIGNATURE": f"ts={ts},v1={digest}", "HTTP_X_REQUEST_ID": request_id}


def test_webhook_checks_signature_and_ignores_other_seller(clinic, owner, charge):
    fake = FakeSDK()
    _connect(clinic, owner, fake)
    token = _issue_link(clinic, charge)
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        APIClient().post(f"{PUBLIC}{token}/pay/")
    attempt = OnlinePayment.objects.get(financial_transaction=charge)
    account = PaymentGatewayAccount.objects.get(organization=clinic["organization"])
    url = f"/api/v1/public/payments/mercadopago/{account.webhook_key}/?data.id=555&type=payment"
    body = {"type": "payment", "data": {"id": "555"}}
    webhook = APIClient()

    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        forged = webhook.post(url, body, format="json", HTTP_X_SIGNATURE="ts=1,v1=abc", HTTP_X_REQUEST_ID="x")
        assert forged.status_code == 401
        assert webhook.post("/api/v1/public/payments/mercadopago/chave-errada/?data.id=555&type=payment", body, format="json").status_code == 401

        # Pagamento de outra conta com a mesma referência: ignorado.
        fake.payments.append(_approved(str(attempt.external_reference), payment_id=555, collector="999"))
        assert webhook.post(url, body, format="json", **_signed_headers("segredo-ficticio", "555")).status_code == 200
        charge.refresh_from_db()
        assert charge.payment_status == FinancialTransaction.PaymentStatus.PENDING

        fake.payments[0]["collector_id"] = int(SELLER_ID)
        assert webhook.post(url, body, format="json", **_signed_headers("segredo-ficticio", "555", "req-2")).status_code == 200

    charge.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID


def test_other_organization_cannot_issue_link(clinic, owner, charge):
    _connect(clinic, owner, FakeSDK())
    stranger = make_user("outra.clinica@example.test", "Outra Fictícia")
    from apps.communications.tests.test_system_notifications import make_organization

    other_org = make_organization(stranger, "outra-clinica")
    response = client_for(stranger, other_org).post(f"/api/v1/finances/{charge.pk}/payment-link/")
    assert response.status_code == 404


def test_reconcile_confirms_open_checkout_without_webhook(clinic, owner, charge):
    """Sem webhook, a rotina periódica confere a tentativa aberta e dá baixa."""

    from apps.finances.services.online_payments import reconcile_open_payments

    fake = FakeSDK()
    _connect(clinic, owner, fake)
    token = _issue_link(clinic, charge)
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        APIClient().post(f"{PUBLIC}{token}/pay/")
        attempt = OnlinePayment.objects.get(financial_transaction=charge)
        # Antes de pagar: confere, mas nada muda.
        assert reconcile_open_payments() == 1
        charge.refresh_from_db()
        assert charge.payment_status == FinancialTransaction.PaymentStatus.PENDING

        fake.payments.append(_approved(str(attempt.external_reference)))
        assert reconcile_open_payments() == 1
        # Já aplicada: sai da lista de conferência.
        assert reconcile_open_payments() == 0

        # Tentativas antigas ficam de fora.
        OnlinePayment.objects.filter(pk=attempt.pk).update(
            applied_at=None, status=OnlinePayment.Status.PENDING, created_at=timezone.now() - timedelta(days=3)
        )
        assert reconcile_open_payments() == 0

    charge.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    assert charge.paid_amount == Decimal("150.00")


def test_preference_sends_notification_url_when_backend_is_public(clinic, owner, charge, settings):
    settings.BACKEND_PUBLIC_URL = "https://api.elo.example.test"
    fake = FakeSDK()
    _connect(clinic, owner, fake)
    token = _issue_link(clinic, charge)
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        assert APIClient().post(f"{PUBLIC}{token}/pay/").status_code == 200
    key = PaymentGatewayAccount.objects.get(organization=clinic["organization"]).webhook_key
    assert fake.preferences[0]["notification_url"] == (
        f"https://api.elo.example.test/api/v1/public/payments/mercadopago/{key}/?source_news=webhooks"
    )


# --- Estornos e contestações -------------------------------------------------


def _paid_online(clinic, owner, charge):
    """Cobrança quitada inteira por um pagamento online aprovado."""

    fake = FakeSDK()
    _connect(clinic, owner, fake)
    token = _issue_link(clinic, charge)
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        APIClient().post(f"{PUBLIC}{token}/pay/")
        attempt = OnlinePayment.objects.get(financial_transaction=charge)
        fake.payments.append(_approved(str(attempt.external_reference)))
        APIClient().post(f"{PUBLIC}{token}/payment-status/")
    charge.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    return fake, attempt


def _reconcile(fake, django_capture_on_commit_callbacks):
    from apps.finances.services.online_payments import reconcile_reversals

    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        with django_capture_on_commit_callbacks(execute=True):
            return reconcile_reversals()


def _notices(event_type):
    from apps.communications.models import InAppNotification

    return InAppNotification.objects.filter(notification_type=event_type)


@pytest.mark.parametrize(
    ("provider_status", "attempt_status", "event"),
    [
        ("refunded", OnlinePayment.Status.REFUNDED, "financial.online_payment_refunded"),
        ("charged_back", OnlinePayment.Status.CHARGED_BACK, "financial.online_payment_charged_back"),
    ],
)
def test_full_refund_or_chargeback_reverts_charge_and_warns_team(
    clinic, owner, charge, django_capture_on_commit_callbacks, provider_status, attempt_status, event
):
    fake, attempt = _paid_online(clinic, owner, charge)
    fake.payments[0].update(status=provider_status, transaction_amount_refunded=150.0)

    assert _reconcile(fake, django_capture_on_commit_callbacks) == 1

    charge.refresh_from_db()
    attempt.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.REFUNDED
    assert attempt.status == attempt_status
    assert attempt.refunded_amount == Decimal("150.00")
    notices = _notices(event)
    # Terapeuta da cobrança e a dona da organização, sem nome do paciente.
    assert {n.recipient_id for n in notices} == {clinic["therapist"].pk, owner.pk}
    assert all(clinic["patient"].full_name not in n.message for n in notices)
    assert "marcada como estornada" in notices.first().message

    # Conferir de novo não estorna duas vezes nem repete o aviso.
    _reconcile(fake, django_capture_on_commit_callbacks)
    assert _notices(event).count() == 2


def test_partial_refund_keeps_charge_paid_and_asks_for_review(clinic, owner, charge, django_capture_on_commit_callbacks):
    fake, attempt = _paid_online(clinic, owner, charge)
    fake.payments[0].update(status_detail="partially_refunded", transaction_amount_refunded=50.0)

    _reconcile(fake, django_capture_on_commit_callbacks)

    charge.refresh_from_db()
    attempt.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    assert attempt.status == OnlinePayment.Status.APPROVED
    assert attempt.refunded_amount == Decimal("50.00")
    notice = _notices("financial.online_payment_partially_refunded").first()
    assert notice is not None and "R$ 50,00" in notice.message


def test_dispute_warns_team_without_touching_charge(clinic, owner, charge, django_capture_on_commit_callbacks):
    fake, attempt = _paid_online(clinic, owner, charge)
    fake.payments[0].update(status="in_mediation")

    _reconcile(fake, django_capture_on_commit_callbacks)

    charge.refresh_from_db()
    attempt.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    assert attempt.status == OnlinePayment.Status.DISPUTED
    assert _notices("financial.online_payment_disputed").exists()

    # Contestação resolvida a favor da clínica: volta a aprovado, sem nova baixa.
    fake.payments[0].update(status="approved")
    _reconcile(fake, django_capture_on_commit_callbacks)
    charge.refresh_from_db()
    attempt.refresh_from_db()
    assert attempt.status == OnlinePayment.Status.APPROVED
    assert charge.paid_amount == Decimal("150.00")


def test_refund_of_charge_with_other_payments_only_warns(clinic, owner, charge, django_capture_on_commit_callbacks):
    """Se a cobrança não foi quitada só por este pagamento, ninguém mexe nela sozinho."""

    fake, attempt = _paid_online(clinic, owner, charge)
    OnlinePayment.objects.filter(pk=attempt.pk).update(amount=Decimal("100.00"))
    fake.payments[0].update(status="refunded", transaction_amount_refunded=100.0)

    _reconcile(fake, django_capture_on_commit_callbacks)

    charge.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    notice = _notices("financial.online_payment_refunded").first()
    assert "não foi alterada" in notice.message


# --- Pago a mais -----------------------------------------------------------------------


def _opened_checkout(clinic, owner, charge):
    """Link aberto pelo valor cheio: o checkout de R$ 150,00 já está com o paciente."""

    fake = FakeSDK()
    _connect(clinic, owner, fake)
    token = _issue_link(clinic, charge)
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        APIClient().post(f"{PUBLIC}{token}/pay/")
    return fake, token, OnlinePayment.objects.get(financial_transaction=charge)


def _pay(fake, token, attempt, capture):
    fake.payments.append(_approved(str(attempt.external_reference)))
    with mock.patch("apps.finances.services.online_payments._sdk", return_value=fake):
        with capture(execute=True):
            APIClient().post(f"{PUBLIC}{token}/payment-status/")


def _cash(charge, amount):
    from apps.finances.services.payments import register_payment

    return register_payment(financial_transaction=charge, payment_method="cash", amount=Decimal(amount))


@pytest.mark.parametrize(("cash", "excess"), [("50.00", "50.00"), ("150.00", "150.00")])
def test_paying_more_than_what_was_left_is_recorded_and_warned(
    clinic, owner, charge, django_capture_on_commit_callbacks, cash, excess
):
    fake, token, attempt = _opened_checkout(clinic, owner, charge)
    _cash(charge, cash)
    _pay(fake, token, attempt, django_capture_on_commit_callbacks)

    attempt.refresh_from_db()
    charge.refresh_from_db()
    assert attempt.excess_amount == Decimal(excess)
    assert charge.paid_amount == Decimal("150.00") and charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    notices = _notices("financial.online_payment_excess")
    assert {n.recipient_id for n in notices} == {clinic["therapist"].pk, owner.pk}
    shown = "R$ " + excess.replace(".", ",")
    assert all(shown in n.message and clinic["patient"].full_name not in n.message for n in notices)

    # Conferir de novo não repete a baixa nem o aviso.
    _reconcile(fake, django_capture_on_commit_callbacks)
    charge.refresh_from_db()
    assert charge.paid_amount == Decimal("150.00") and _notices("financial.online_payment_excess").count() == 2


def test_cancelled_charge_paid_online_is_all_excess(clinic, owner, charge, django_capture_on_commit_callbacks):
    fake, token, attempt = _opened_checkout(clinic, owner, charge)
    from apps.finances.services.online_payments import apply_provider_payment

    FinancialTransaction.objects.filter(pk=charge.pk).update(payment_status="cancelled")
    with django_capture_on_commit_callbacks(execute=True):
        apply_provider_payment(PaymentGatewayAccount.objects.get(), _approved(str(attempt.external_reference)))
    attempt.refresh_from_db()
    charge.refresh_from_db()
    assert attempt.excess_amount == Decimal("150.00") and charge.payment_status == "cancelled"
    assert charge.paid_amount == 0 and not charge.receipts.exists()


def test_exact_payment_has_no_excess(clinic, owner, charge, django_capture_on_commit_callbacks):
    _, attempt = _paid_online(clinic, owner, charge)
    attempt.refresh_from_db()
    assert attempt.excess_amount == 0 and not _notices("financial.online_payment_excess").exists()


def test_full_refund_does_not_undo_the_cash_received(clinic, owner, charge, django_capture_on_commit_callbacks):
    """R$ 50 em dinheiro + R$ 150 online: estornar o online não apaga os R$ 50."""

    fake, token, attempt = _opened_checkout(clinic, owner, charge)
    _cash(charge, "50.00")
    _pay(fake, token, attempt, django_capture_on_commit_callbacks)
    fake.payments[0].update(status="refunded", transaction_amount_refunded=150.0)
    _reconcile(fake, django_capture_on_commit_callbacks)
    charge.refresh_from_db()
    assert charge.payment_status == FinancialTransaction.PaymentStatus.PAID
    assert "não foi alterada" in _notices("financial.online_payment_refunded").first().message


# --- Cada recebimento ------------------------------------------------------------------


def test_each_payment_keeps_its_own_day_and_method(charge):
    from apps.finances.services.payments import register_payment

    first, second = timezone.now() - timedelta(days=5), timezone.now() - timedelta(days=1)
    register_payment(financial_transaction=charge, payment_method="cash", amount=Decimal("50"), paid_at=first)
    register_payment(financial_transaction=charge, payment_method="pix", amount=Decimal("100"), paid_at=second)
    assert list(charge.receipts.values_list("amount", "payment_method", "paid_at")) == [
        (Decimal("50.00"), "cash", first),
        (Decimal("100.00"), "pix", second),
    ]


def test_payment_made_before_the_table_gets_its_own_line(charge):
    old = timezone.now() - timedelta(days=9)
    FinancialTransaction.objects.filter(pk=charge.pk).update(
        payment_status="partial", paid_amount=Decimal("40"), paid_at=old, payment_method="cash"
    )
    _cash(charge, "110.00")
    assert list(charge.receipts.values_list("amount", "paid_at"))[0] == (Decimal("40.00"), old)
    assert sum(item.amount for item in charge.receipts.all()) == Decimal("150.00")
