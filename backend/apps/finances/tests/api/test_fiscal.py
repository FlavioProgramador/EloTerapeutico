"""Nota fiscal e Receita Saúde: permissões, isolamento e um documento por cobrança. Dados fictícios."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.finances.models import FinancialTransaction, FiscalDocument, FiscalSettings, ReceitaSaudeSettings
from apps.finances.services.carne_leao import build_month
from apps.organizations.models import ClinicProfile, OrganizationMembership
from apps.users.models import PracticeSettings

pytestmark = pytest.mark.django_db

BASE = "/api/v1/finances/"
Role = OrganizationMembership.Role


def promote(organization):
    OrganizationMembership.objects.filter(organization=organization).update(role=OrganizationMembership.Role.OWNER)
    return organization


@pytest.fixture
def clinic():
    owner = make_user("dona.fiscal@example.test", "Ana Dona")
    organization = promote(make_organization(owner, "clinica-fiscal"))
    PracticeSettings.objects.update_or_create(user=owner, defaults={"document": "39053344705"})
    therapist = make_user("equipe.fiscal@example.test", "Bruno Equipe")
    add_member(organization, therapist, Role.THERAPIST, default=True)
    reception = make_user("recepcao.fiscal@example.test", "Clara Recepção")
    add_member(organization, reception, Role.RECEPTIONIST, default=True)
    return {
        "owner": owner,
        "organization": organization,
        "therapist": therapist,
        "reception": reception,
        "patient": make_patient(organization, owner),
        "api": client_for(owner, organization),
    }


def paid(clinic, *, amount="150.00", day=10, **extra):
    paid_at = timezone.make_aware(datetime(2026, 11, day, 15, 0))
    return FinancialTransaction.objects.create(
        **{
            "organization": clinic["organization"],
            "therapist": clinic["owner"],
            "patient": clinic["patient"],
            "transaction_type": "income",
            "category": "session",
            "amount": Decimal(amount),
            "paid_amount": Decimal(amount),
            "payment_status": "paid",
            "paid_at": paid_at,
            "due_date": paid_at.date(),
            **extra,
        }
    )


def enable(clinic):
    return FiscalSettings.objects.update_or_create(
        organization=clinic["organization"], defaults={"enabled": True, "service_item": "4.16"}
    )[0]


def note(api, charge, number="1", **extra):
    return api.put(
        f"{BASE}invoices/{charge.pk}/", {"number": number, "issued_on": "2026-11-15", **extra}, format="json"
    )


def preview(api):
    return api.get(f"{BASE}carne-leao/", {"month": "2026-11"}).json()


def confirm(api, *charges):
    return api.post(
        f"{BASE}carne-leao/confirm/", {"month": "2026-11", "transactions": [c.pk for c in charges]}, format="json"
    )


def test_enabling_requires_the_whole_checklist(clinic):
    api, url = clinic["api"], f"{BASE}invoices/settings/"
    refused = api.patch(url, {"enabled": True}, format="json")
    assert refused.status_code == 400
    assert "enabled" in refused.json()["error"]["details"]
    organization = clinic["organization"]
    organization.document = "11.222.333/0001-81"
    organization.save(update_fields=["document"])
    ClinicProfile.objects.update_or_create(
        organization=organization,
        defaults={"ibge_city_code": "3550308", "tax_regime": "simples", "does_not_issue_invoices": True},
    )
    response = api.patch(url, {"enabled": True, "service_item": "4.16", "iss_rate": "2.00"}, format="json")
    assert response.status_code == 200, response.content
    assert all(step["done"] for step in response.json()["checklist"])
    assert not ClinicProfile.objects.get(organization=organization).does_not_issue_invoices
    # Ativada, não dá para tirar o serviço e deixar a configuração pela metade.
    assert api.patch(url, {"service_item": ""}, format="json").status_code == 400
    # Desligar é sempre possível.
    assert api.patch(url, {"enabled": False}, format="json").status_code == 200


@pytest.mark.parametrize("payload", [{"iss_rate": "5.01"}, {"iss_rate": "-1"}, {"national_code": "41601"}, {"service_item": "9.99"}])
def test_invalid_service_data_is_refused(clinic, payload):
    assert clinic["api"].patch(f"{BASE}invoices/settings/", payload, format="json").status_code == 400


def test_only_the_management_changes_settings(clinic):
    for user, status in ((clinic["therapist"], 200), (clinic["reception"], 403)):
        api = client_for(user, clinic["organization"])
        assert api.get(f"{BASE}invoices/settings/").status_code == status
        assert api.patch(f"{BASE}invoices/settings/", {"description": "x"}, format="json").status_code == 403


def test_note_is_recorded_corrected_and_undone(clinic):
    charge, api = paid(clinic), clinic["api"]
    assert note(api, charge).status_code == 400  # nota desligada
    enable(clinic)
    assert note(api, charge, "101", link="https://nota.example.test/101").status_code == 200
    assert note(api, charge, "102").status_code == 200
    document = FiscalDocument.objects.get()
    assert (document.number, document.link, document.amount) == ("102", "", Decimal("150.00"))
    row = api.get(f"{BASE}invoices/", {"month": "2026-11"}).json()["charges"][0]
    assert row["document"]["number"] == "102" and row["payer_cpf"] == "529.982.247-25"
    assert api.delete(f"{BASE}invoices/{charge.pk}/").status_code == 204
    assert not FiscalDocument.objects.exists()
    assert api.delete(f"{BASE}invoices/{charge.pk}/").status_code == 404


@pytest.mark.parametrize(
    "extra",
    [
        {"issued_on": "2999-01-01"},
        {"link": "http://nota.example.test"},
        {"link": "javascript:alert(1)"},
        {"number": "  "},
    ],
)
def test_invalid_note_is_refused(clinic, extra):
    enable(clinic)
    assert note(clinic["api"], paid(clinic), **extra).status_code == 400


def test_only_received_income_can_have_a_note(clinic):
    enable(clinic)
    pending = paid(clinic, payment_status="pending", paid_amount=Decimal("0"), paid_at=None)
    assert note(clinic["api"], pending).status_code == 400
    expense = paid(clinic, transaction_type="expense", category="rent", patient=None)
    assert note(clinic["api"], expense).status_code == 404


def test_one_note_may_cover_several_charges(clinic):
    enable(clinic)
    for charge in (paid(clinic, day=3), paid(clinic, day=10)):
        assert note(clinic["api"], charge, "7").status_code == 200


def test_note_belongs_to_the_clinic_and_its_management(clinic):
    enable(clinic)
    own = paid(clinic, therapist=clinic["therapist"])
    other = paid(clinic)
    therapist = client_for(clinic["therapist"], clinic["organization"])
    data = therapist.get(f"{BASE}invoices/", {"month": "2026-11"}).json()
    assert not data["can_manage"]
    assert [row["id"] for row in data["charges"]] == [own.pk]
    assert data["charges"][0]["payer_cpf"] == ""
    assert note(therapist, own).status_code == 403
    assert note(clinic["api"], other).status_code == 200
    assert therapist.delete(f"{BASE}invoices/{other.pk}/").status_code == 404
    assert therapist.get(f"{BASE}invoices/export/", {"month": "2026-11"}).status_code == 403
    reception = client_for(clinic["reception"], clinic["organization"])
    assert reception.get(f"{BASE}invoices/", {"month": "2026-11"}).status_code == 403

    stranger = make_user("fora.fiscal@example.test", "Dario Fora")
    organization = promote(make_organization(stranger, "outra-fiscal"))
    outside = client_for(stranger, organization)
    FiscalSettings.objects.create(organization=organization, enabled=True, service_item="4.16")
    assert note(outside, own).status_code == 404
    assert outside.delete(f"{BASE}invoices/{other.pk}/").status_code == 404
    assert outside.get(f"{BASE}invoices/{other.pk}/file/").status_code == 404
    assert outside.get(f"{BASE}invoices/", {"month": "2026-11"}).json()["charges"] == []


def test_charge_with_document_cannot_be_deleted(clinic):
    enable(clinic)
    charge = paid(clinic)
    note(clinic["api"], charge)
    assert clinic["api"].delete(f"{BASE}{charge.pk}/").status_code == 400
    assert FinancialTransaction.objects.filter(pk=charge.pk).exists()


def test_refund_and_new_value_are_pointed_out(clinic):
    enable(clinic)
    refunded, changed = paid(clinic, day=3), paid(clinic, day=10)
    paid(clinic, day=12, payment_status="refunded")  # sem nota: não interessa
    for charge in (refunded, changed):
        note(clinic["api"], charge)
    FinancialTransaction.objects.filter(pk=refunded.pk).update(payment_status="refunded")
    FinancialTransaction.objects.filter(pk=changed.pk).update(amount=200, paid_amount=200)
    rows = clinic["api"].get(f"{BASE}invoices/", {"month": "2026-11"}).json()["charges"]
    assert [(row["refunded"], row["document"]["outdated"]) for row in rows] == [(True, False), (False, True)]


def test_month_follows_the_clinic_clock(clinic):
    # 30/11 às 23h em São Paulo já é dezembro em UTC.
    late = timezone.make_aware(datetime(2026, 11, 30, 23, 0), timezone.get_fixed_timezone(-180))
    paid(clinic, paid_at=late)
    rows = clinic["api"].get(f"{BASE}invoices/", {"month": "2026-11"}).json()["charges"]
    assert [row["paid_on"] for row in rows] == ["2026-11-30"]
    assert clinic["api"].get(f"{BASE}invoices/", {"month": "2026-12"}).json()["charges"] == []


def test_spreadsheet_is_safe_and_complete(clinic):
    enable(clinic)
    clinic["patient"].full_name = "=HYPERLINK(1)"
    clinic["patient"].save(update_fields=["full_name"])
    charge = paid(clinic)
    paid(clinic, day=20)
    note(clinic["api"], charge, "55")
    response = clinic["api"].get(f"{BASE}invoices/export/", {"month": "2026-11"})
    lines = response.content.decode("utf-8-sig").splitlines()
    assert len(lines) == 3
    assert "'=HYPERLINK(1)" in lines[1] and ";=HYPER" not in lines[1]
    assert "NFS-e;55;15/11/2026" in lines[1]
    assert lines[2].endswith("Pendente")
    assert "no-store" in response["Cache-Control"]


def pdf(content=b"%PDF-1.4 ficticio", name="nota.pdf", kind="application/pdf"):
    return {"file": SimpleUploadedFile(name, content, content_type=kind)}


@pytest.fixture
def noted(clinic, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    settings.CLINICAL_UPLOAD_SCANNER_BACKEND = "mock_clean"
    settings.CLINICAL_UPLOAD_SCANNER_ALLOW_MOCK = True
    enable(clinic)
    charge = paid(clinic)
    note(clinic["api"], charge)
    return charge


def test_pdf_is_kept_private_and_removed_with_the_record(clinic, noted, django_capture_on_commit_callbacks):
    url, api = f"{BASE}invoices/{noted.pk}/file/", clinic["api"]
    assert api.get(url).status_code == 404
    assert api.post(url, pdf(), format="multipart").status_code == 200
    first = FiscalDocument.objects.get().file
    with django_capture_on_commit_callbacks(execute=True):
        assert api.post(url, pdf(b"%PDF-1.4 segunda"), format="multipart").status_code == 200
    assert not first.storage.exists(first.name)
    response = api.get(url)
    assert b"".join(response.streaming_content) == b"%PDF-1.4 segunda"
    response.close()
    assert "attachment" in response["Content-Disposition"] and "no-store" in response["Cache-Control"]
    current = FiscalDocument.objects.get().file
    with django_capture_on_commit_callbacks(execute=True):
        api.delete(f"{BASE}invoices/{noted.pk}/")
    assert not current.storage.exists(current.name)


@pytest.mark.parametrize(
    "upload",
    [
        {"content": b"<html>"},
        {"name": "nota.html", "kind": "text/html"},
        {"name": "nota.png", "kind": "image/png", "content": b"\x89PNG\r\n\x1a\n"},
        {"content": b"%PDF-" + b"0" * (5 * 1024 * 1024)},
    ],
)
def test_bad_files_are_refused(clinic, noted, upload):
    url = f"{BASE}invoices/{noted.pk}/file/"
    assert clinic["api"].post(url, pdf(**upload), format="multipart").status_code == 400


@pytest.mark.parametrize("backend", ["mock_infected", "disabled"])
def test_file_needs_a_clean_scan(clinic, noted, settings, backend):
    settings.CLINICAL_UPLOAD_SCANNER_BACKEND = backend
    response = clinic["api"].post(f"{BASE}invoices/{noted.pk}/file/", pdf(), format="multipart")
    assert response.status_code == 400
    assert not FiscalDocument.objects.get().file


def test_charge_has_note_or_receipt_never_both(clinic):
    enable(clinic)
    noted_charge, receipt_charge = paid(clinic, day=3), paid(clinic, day=10)
    note(clinic["api"], noted_charge)
    data = preview(clinic["api"])
    assert (data["lines"], data["with_invoice"], data["transactions"]) == (1, 1, [receipt_charge.pk])
    # Pedir a confirmação da que tem nota não cria recibo.
    assert confirm(clinic["api"], noted_charge, receipt_charge).json() == {"confirmed": 1}
    assert note(clinic["api"], receipt_charge).status_code == 400
    assert {d.transaction_id: d.kind for d in FiscalDocument.objects.all()} == {
        noted_charge.pk: "nfse",
        receipt_charge.pk: "receita_saude",
    }


def test_confirmed_receipts_do_not_go_in_the_file_again(clinic):
    charge = paid(clinic)
    assert confirm(clinic["api"], charge).json() == {"confirmed": 1}
    data = preview(clinic["api"])
    assert (data["lines"], data["confirmed"], data["can_download"]) == (0, 1, False)
    assert confirm(clinic["api"], charge).json() == {"confirmed": 0}
    FinancialTransaction.objects.filter(pk=charge.pk).update(amount=300, paid_amount=300)
    assert "valor mudou" in preview(clinic["api"])["skipped"][0]["problem"]
    # Desfazer devolve a cobrança ao arquivo.
    assert clinic["api"].delete(f"{BASE}invoices/{charge.pk}/").status_code == 204
    assert preview(clinic["api"])["lines"] == 1


def test_receipt_is_personal(clinic):
    charge = paid(clinic, therapist=clinic["therapist"])
    assert confirm(clinic["api"], charge).json() == {"confirmed": 0}
    therapist = client_for(clinic["therapist"], clinic["organization"])
    assert confirm(therapist, charge).json() == {"confirmed": 1}
    # Nem a gestão desfaz o recibo de outra pessoa.
    assert clinic["api"].delete(f"{BASE}invoices/{charge.pk}/").status_code == 403
    reception = client_for(clinic["reception"], clinic["organization"])
    assert reception.get(f"{BASE}receita-saude/").status_code == 403


def test_receita_saude_settings(clinic):
    api, url = clinic["api"], f"{BASE}receita-saude/"
    data = api.get(url).json()
    assert data["enabled"] and data["occupation"] == "255"
    assert not ReceitaSaudeSettings.objects.exists()  # só ler não grava
    assert api.patch(url, {"occupation": "999"}, format="json").status_code == 400
    assert api.patch(url, {"occupation": "225"}, format="json").json()["occupation"] == "225"
    export = build_month(
        organization=clinic["organization"], therapist=clinic["owner"], year=2026, month=11, occupation="225"
    )
    assert export.blocking == []
    assert api.patch(url, {"enabled": False}, format="json").json()["occupation"] == "225"
    assert "desligado" in preview(api)["blocking"][0]
    # A escolha é de cada profissional.
    therapist = client_for(clinic["therapist"], clinic["organization"])
    assert therapist.get(url).json()["enabled"]


def test_patients_without_cpf_are_the_ones_left_out_of_the_file(clinic):
    patient, url = clinic["patient"], f"{BASE}receita-saude/"
    assert clinic["api"].get(url).json()["patients"] == []
    patient.financial_responsible_name = "Responsável Fictício"
    patient.financial_responsible_cpf = "11111111111"
    patient.save(update_fields=["financial_responsible_name", "financial_responsible_cpf"])
    assert clinic["api"].get(url).json()["patients"][0]["who"] == "payer"
    patient.cpf = ""
    patient.save(update_fields=["cpf"])
    data = clinic["api"].get(url).json()
    assert data["patients"] == [{"id": patient.pk, "name": patient.full_name, "who": "patient"}]
    therapist = client_for(clinic["therapist"], clinic["organization"])
    assert therapist.get(url).json()["patients"] == []
