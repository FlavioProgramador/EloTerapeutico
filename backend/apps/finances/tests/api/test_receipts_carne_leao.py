"""Recibo em PDF e arquivo do Carnê-Leão (Receita Saúde), com dados fictícios."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.documents.models import GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.finances.services.receipts import amount_in_words
from apps.organizations.models import OrganizationMembership
from apps.users.models import PracticeSettings

pytestmark = pytest.mark.django_db

PROFESSIONAL_CPF = "39053344705"
PAYER_CPF = "11144477735"


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.recibo@example.test", "Ana Terapeuta")
    therapist.crp_number = "CRP 06/123456"
    therapist.save(update_fields=["crp_number"])
    organization = make_organization(therapist, "clinica-recibo")
    receptionist = make_user("recepcao.recibo@example.test", "Bruno Recepção")
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST, default=True)
    patient = make_patient(organization, therapist)  # CPF 529.982.247-25
    return {"therapist": therapist, "organization": organization, "receptionist": receptionist, "patient": patient}


def _paid(clinic, *, amount="150.00", patient=None, therapist=None, day=10, status=FinancialTransaction.PaymentStatus.PAID):
    paid_at = timezone.make_aware(datetime(2026, 11, day, 15, 0))
    return FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=therapist or clinic["therapist"],
        patient=patient or clinic["patient"],
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SESSION,
        amount=Decimal(amount),
        paid_amount=Decimal(amount) if status != FinancialTransaction.PaymentStatus.PENDING else Decimal("0"),
        payment_status=status,
        paid_at=paid_at if status != FinancialTransaction.PaymentStatus.PENDING else None,
        payment_method=FinancialTransaction.PaymentMethod.PIX,
        due_date=paid_at.date(),
    )


def _set_professional_cpf(clinic, cpf=PROFESSIONAL_CPF):
    PracticeSettings.objects.update_or_create(user=clinic["therapist"], defaults={"document": cpf})


def test_amount_in_words():
    assert amount_in_words(Decimal("150.00")) == "cento e cinquenta reais"
    assert amount_in_words(Decimal("1200.50")) == "mil e duzentos reais e cinquenta centavos"
    assert amount_in_words(Decimal("1250.00")) == "mil duzentos e cinquenta reais"


def test_receipt_is_issued_once_per_charge(clinic):
    _set_professional_cpf(clinic)
    patient = clinic["patient"]
    patient.financial_responsible_name = "Responsável Fictício"
    patient.financial_responsible_cpf = PAYER_CPF
    patient.save(update_fields=["financial_responsible_name", "financial_responsible_cpf"])
    charge = _paid(clinic)
    client = client_for(clinic["therapist"], clinic["organization"])

    first = client.post(f"/api/v1/finances/{charge.pk}/receipt/")
    assert first.status_code == 200, first.content
    assert first["Content-Type"] == "application/pdf"
    number = first["X-Receipt-Number"]
    document = GeneratedDocument.objects.get(idempotency_key=f"receipt:{charge.pk}")
    assert document.document_type == "receipt" and document.document_number == number
    assert "Responsável Fictício" in document.rendered_content
    assert "111.444.777-35" in document.rendered_content
    assert "cento e cinquenta reais" in document.rendered_content
    assert "Paciente Fictício" in document.rendered_content  # beneficiário

    second = client.post(f"/api/v1/finances/{charge.pk}/receipt/")
    assert second.status_code == 200 and second["X-Receipt-Number"] == number
    assert GeneratedDocument.objects.filter(document_type="receipt").count() == 1


def test_receipt_requires_received_payment_and_finance_permission(clinic):
    pending = _paid(clinic, status=FinancialTransaction.PaymentStatus.PENDING)
    client = client_for(clinic["therapist"], clinic["organization"])
    assert client.post(f"/api/v1/finances/{pending.pk}/receipt/").status_code == 400

    paid = _paid(clinic)
    receptionist = client_for(clinic["receptionist"], clinic["organization"])
    assert receptionist.post(f"/api/v1/finances/{paid.pk}/receipt/").status_code in {403, 404}


def test_carne_leao_file_follows_official_receita_saude_layout(clinic):
    _set_professional_cpf(clinic)
    _paid(clinic, amount="150.00", day=10)
    _paid(clinic, amount="200.50", day=20)
    no_cpf = make_patient(clinic["organization"], clinic["therapist"], cpf="")
    _paid(clinic, patient=no_cpf, day=12)
    colleague = make_user("colega.recibo@example.test", "Colega Fictícia")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    _paid(clinic, therapist=colleague, day=11)  # de outro profissional: fica fora

    client = client_for(clinic["therapist"], clinic["organization"])
    preview = client.get("/api/v1/finances/carne-leao/", {"month": "2026-11"}).json()
    assert preview["lines"] == 2 and preview["total"] == "350.50"
    assert preview["can_download"] is True
    assert [item["problem"] for item in preview["skipped"]] == [
        "CPF de quem pagou ausente ou inválido (responsável financeiro ou paciente)."
    ]

    response = client.get("/api/v1/finances/carne-leao/file/", {"month": "2026-11", "occupation": "255"})
    assert response.status_code == 200
    assert response["Content-Type"].endswith("windows-1252")
    raw = response.content
    assert raw.endswith(b"\r\n")
    lines = raw.decode("cp1252").strip("\r\n").split("\r\n")
    assert len(lines) == 2
    fields = lines[0].split(";")
    assert len(fields) == 16
    assert fields[:5] == ["10/11/2026", "R01.001.001", "255", "150,00", ""]
    assert fields[6:9] == ["PF", "52998224725", "52998224725"]
    assert fields[9:14] == ["", "", "", "", "S"]
    assert fields[14:] == [PROFESSIONAL_CPF, "CRP 06/123456"]
    assert "Paciente" not in fields[5]  # a descrição não leva o nome do paciente
    assert lines[1].split(";")[3] == "200,50"


def test_carne_leao_blocks_without_valid_professional_cpf(clinic):
    _paid(clinic)
    client = client_for(clinic["therapist"], clinic["organization"])
    preview = client.get("/api/v1/finances/carne-leao/", {"month": "2026-11"}).json()
    assert preview["can_download"] is False and preview["blocking"]
    assert client.get("/api/v1/finances/carne-leao/file/", {"month": "2026-11"}).status_code == 400

    _set_professional_cpf(clinic, cpf="12345678900")  # dígitos inválidos
    assert client.get("/api/v1/finances/carne-leao/", {"month": "2026-11"}).json()["can_download"] is False
    assert client.get("/api/v1/finances/carne-leao/", {"month": "2026-11", "occupation": "999"}).json()["blocking"]
    assert client.get("/api/v1/finances/carne-leao/", {"month": "2026-13"}).status_code == 400

    receptionist = client_for(clinic["receptionist"], clinic["organization"])
    assert receptionist.get("/api/v1/finances/carne-leao/", {"month": "2026-11"}).status_code == 403
