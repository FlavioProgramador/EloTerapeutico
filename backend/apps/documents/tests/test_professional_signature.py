"""Assinatura do profissional: cadastro, uso no PDF e isolamento (dados fictícios)."""

from __future__ import annotations

import pytest
from django.conf import settings
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.audit.models import AuditLog
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_user,
)
from apps.documents.models import GeneratedDocument, ProfessionalSignature
from apps.documents.services.pdf_generation import build_document_html
from apps.documents.services.signature_ink import on_the_line
from apps.organizations.models import OrganizationMembership

from .test_signature_ink import DRAWING, picture
from .test_signatures import URL, clinic, pdf_text  # noqa: F401

pytestmark = pytest.mark.django_db

MINE = "/api/v1/documents/my-signature/"
BLANK = on_the_line("")


@pytest.fixture
def draft(clinic):  # noqa: F811
    """Outro documento da mesma terapeuta, ainda sem PDF."""

    clinic["therapist"].council_type = "CRP"
    clinic["therapist"].crp_number = "06/999001"
    clinic["therapist"].save()
    created = clinic["client"].post(
        URL,
        {"template_public_id": str(clinic["document"].template.public_id), "patient_id": clinic["patient"].pk},
        format="json",
    )
    assert created.status_code == 201, created.data
    return {**clinic, "url": f"{URL}{created.data['public_id']}/", "pk": created.data["public_id"]}


def generated(data) -> GeneratedDocument:
    return GeneratedDocument.objects.get(public_id=data["pk"])


def test_draw_replace_and_remove(clinic):  # noqa: F811
    client = clinic["client"]
    assert client.get(MINE).data["has_signature"] is False

    saved = client.put(MINE, DRAWING, format="json")
    assert saved.status_code == 200 and saved.data["image"].startswith("data:image/png;base64,")
    assert saved["Cache-Control"] == "private, no-store"
    replaced = client.put(MINE, {"file": picture()}, format="multipart")
    assert replaced.status_code == 200 and replaced.data["image"] != saved.data["image"]
    assert ProfessionalSignature.objects.count() == 1

    assert client.delete(MINE).data["has_signature"] is False
    assert not ProfessionalSignature.objects.exists()


def test_bad_input_says_what_to_do(clinic):  # noqa: F811
    response = clinic["client"].put(MINE, {**DRAWING, "strokes": []}, format="json")
    assert response.status_code == 400 and "Desenhe a sua assinatura" in str(response.data)
    assert clinic["client"].put(MINE, {"file": picture(draw=False)}, format="multipart").status_code == 400


def test_image_is_encrypted_and_stays_out_of_the_audit(clinic, django_capture_on_commit_callbacks):  # noqa: F811
    with django_capture_on_commit_callbacks(execute=True):
        clinic["client"].put(MINE, DRAWING, format="json")
    image = ProfessionalSignature.objects.get().image
    with connection.cursor() as cursor:
        cursor.execute("SELECT image FROM documents_professionalsignature")
        raw = cursor.fetchone()[0]
    assert image not in raw and "iVBOR" not in raw
    event = AuditLog.objects.filter(metadata__operation="professional_signature_saved").get()
    assert "iVBOR" not in str(event.metadata)


def test_each_person_and_clinic_has_its_own(clinic):  # noqa: F811
    clinic["client"].put(MINE, DRAWING, format="json")
    colleague = make_user("colega.assina@example.test", "Bia Terapeuta")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    assert client_for(colleague, clinic["organization"]).get(MINE).data["has_signature"] is False

    boss = make_user("dona.assina@example.test", "Dora Dona")
    other = make_organization(boss, "outra-clinica-assinatura")
    add_member(other, clinic["therapist"], OrganizationMembership.Role.THERAPIST)
    assert client_for(clinic["therapist"], other).get(MINE).data["has_signature"] is False
    outsider = make_user("fora.assina@example.test", "Caio Terapeuta")
    make_organization(outsider, "clinica-de-fora")
    assert client_for(outsider, clinic["organization"]).get(MINE).status_code in (403, 404)


def test_reception_cannot_register_a_signature(clinic):  # noqa: F811
    person = make_user("recepcao.assina@example.test", "Rita Recepção")
    add_member(clinic["organization"], person, OrganizationMembership.Role.RECEPTIONIST)
    assert client_for(person, clinic["organization"]).put(MINE, DRAWING, format="json").status_code == 403


def test_pdf_has_the_signature_only_when_asked(draft):
    draft["client"].put(MINE, DRAWING, format="json")
    assert draft["client"].get(draft["url"]).data["can_include_signature"] is True

    response = draft["client"].post(f"{draft['url']}generate/", {"include_signature": True}, format="json")

    assert response.status_code == 200, response.data
    document = generated(draft)
    assert document.professional_signature == ProfessionalSignature.objects.get().image
    assert document.professional_signed_at is not None
    text = pdf_text(document.pdf_file.read())
    assert "Profissional · CRP 06/999001" in text and " às " in text
    page = build_document_html(document)
    assert BLANK not in page and 'alt="Assinatura"' in page
    assert "professional_signature" not in response.data


def test_without_asking_the_line_stays_blank(draft):
    draft["client"].put(MINE, DRAWING, format="json")
    assert draft["client"].post(f"{draft['url']}generate/").status_code == 200

    document = generated(draft)
    assert document.professional_signature == "" and document.professional_signed_at is None
    assert BLANK in build_document_html(document)


def test_asking_without_a_registered_signature_explains(draft):
    response = draft["client"].post(f"{draft['url']}generate/", {"include_signature": True}, format="json")

    assert response.status_code == 400 and "Cadastre a sua assinatura" in response.data["detail"]
    assert generated(draft).status == GeneratedDocument.Status.DRAFT


def test_nobody_signs_for_the_professional(draft):
    """Nem quem administra a clínica põe a própria assinatura, ou a da terapeuta, no documento dela."""

    draft["client"].put(MINE, DRAWING, format="json")
    manager = make_user("gestao.assina@example.test", "Gil Gestão")
    add_member(draft["organization"], manager, OrganizationMembership.Role.ADMIN)
    client = client_for(manager, draft["organization"])
    client.put(MINE, DRAWING, format="json")

    assert client.get(draft["url"]).data["can_include_signature"] is False
    response = client.post(f"{draft['url']}generate/", {"include_signature": True}, format="json")
    assert response.status_code == 400
    assert generated(draft).professional_signature == ""


def test_issued_document_does_not_change_later(draft):
    draft["client"].put(MINE, DRAWING, format="json")
    draft["client"].post(f"{draft['url']}generate/", {"include_signature": True}, format="json")
    before = generated(draft)
    content = before.pdf_file.read()

    draft["client"].delete(MINE)
    draft["client"].post(f"{draft['url']}generate/", {"include_signature": False}, format="json")

    after = generated(draft)
    assert after.professional_signature == before.professional_signature
    assert after.pdf_hash == before.pdf_hash and after.pdf_file.read() == content


def test_long_name_fits_in_the_block(draft):
    name = "Maria Antonieta Fictícia de Albuquerque Cavalcanti Montenegro e Vasconcelos"
    GeneratedDocument.objects.filter(public_id=draft["pk"]).update(professional_name_snapshot=name)
    assert draft["client"].post(f"{draft['url']}generate/").status_code == 200
    assert name in " ".join(pdf_text(generated(draft).pdf_file.read()).split())


def test_account_export_brings_the_own_signature(clinic):  # noqa: F811
    clinic["client"].put(MINE, DRAWING, format="json")
    exported = clinic["client"].get("/api/v1/auth/me/export/")
    assert exported.status_code == 200
    item = exported.json()["assinatura_nos_documentos"][0]
    assert item["imagem_png_base64"] == ProfessionalSignature.objects.get().image


def test_list_does_not_load_the_images(draft):
    with CaptureQueriesContext(connection) as queries:
        assert draft["client"].get(URL).status_code == 200
    sql = " ".join(query["sql"] for query in queries)
    assert "professional_signature" not in sql and "signature_image" not in sql


def test_production_installs_what_joins_the_signed_pdf():
    """``pypdf`` só é importado na hora de assinar: sem ele, a imagem sobe e a assinatura falha."""

    requirements = (settings.BASE_DIR / "requirements-prod.txt").read_text(encoding="utf-8")
    assert "\npypdf" in requirements
