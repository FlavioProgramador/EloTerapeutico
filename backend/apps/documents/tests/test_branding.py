"""Identidade dos documentos (dados fictícios): validação, HTML, PDF, papéis e isolamento."""

from __future__ import annotations

import io

import pytest
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from PIL import Image

from apps.audit.models import AuditLog
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.core.pdf_engine import HTML, PDF_ENGINE_AVAILABLE
from apps.documents.models import DocumentBranding, DocumentTemplate, GeneratedDocument
from apps.documents.services import branded_layout as layout
from apps.documents.services import branding as service
from apps.documents.services.generated_documents import create_generated_document
from apps.documents.services.pdf_generation import build_document_html, generate_pdf
from apps.organizations.models import ClinicProfile, OrganizationMembership

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
URL = "/api/v1/documents/branding/"


def png(color="red", size=(120, 60)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="PNG")
    return buffer.getvalue()


def upload(content=None, name="logo.png"):
    return SimpleUploadedFile(name, content or png(), content_type="image/png")


@pytest.fixture(autouse=True)
def media(tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path


@pytest.fixture
def team():
    owner = make_user("dona.identidade@example.test", "Dona Fictícia")
    org = make_organization(owner, "clinica-identidade")
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    org.name, org.legal_name, org.document, org.phone = (
        "Espaço Fictício", "Espaço Fictício Ltda", "11.222.333/0001-81", "(11) 3456-7890",
    )
    org.save()
    ClinicProfile.objects.create(
        organization=org, address={"street": "Rua Fictícia", "number": "10", "city": "São Paulo", "state": "SP"}
    )
    people = {"owner": owner}
    for role in (Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER):
        user = make_user(f"{role}.identidade@example.test", f"Pessoa {role}")
        add_member(org, user, role, default=True)
        people[str(role)] = user
    return {"org": org, "patient": make_patient(org, people["therapist"], "Paciente Fictício"), **people}


def api(team, who="owner"):
    return client_for(team[who], team["org"])


def put(team, who="owner", **config):
    return api(team, who).put(URL, {"config": config}, format="json")


def document(team, **extra):
    template = DocumentTemplate.objects.create(
        organization=team["org"], owner=team["therapist"], created_by=team["therapist"],
        updated_by=team["therapist"], name=f"Declaração fictícia {DocumentTemplate.objects.count()}", category="declaracao",
        document_type=DocumentTemplate.DocumentType.OTHER, content="# Declaração\nTexto de {{clinica.nome}}.", **extra,
    )
    return create_generated_document(
        actor=team["therapist"], patient=team["patient"], template=template, title="Declaração"
    ).document


# --- Validação ------------------------------------------------------------------------


@pytest.mark.parametrize(
    "config",
    [
        {"header_color": "red; } body { display:none"},
        {"header_color": "#12345"},
        {"header_color": "#1234567"},
        {"title_color": "#GGGGGG"},
        {"footer_color": None},
        {"font": "Comic Sans"},
        {"logo_position": "top"},
        {"logo_height": 9},
        {"logo_height": 41},
        {"logo_height": "20"},
        {"logo_height": True},
        {"logo_height": 20.5},
        {"show_phone": "sim"},
        {"page_numbers": 1},
        {"title": "x" * 121},
        {"title": ["a"]},
        {"title": "{senha}"},
        {"header_lines": ["a"] * 5},
        {"header_lines": "texto"},
        {"header_lines": [1]},
        {"header_lines": ["{pagina}"]},
        {"footer_lines": ["a"] * 4},
        {"footer_lines": ["x" * 161]},
    ],
)
def test_invalid_config_is_refused(team, config):
    response = put(team, **config)
    assert response.status_code == 400, response.content
    assert not DocumentBranding.objects.filter(is_active=True).exists()


def test_unknown_fields_are_ignored_and_blank_lines_dropped():
    config = service.clean_config({"css": "x", "header_lines": ["  ", " {clinica}   aqui "], "header_color": "#aabbcc"})
    assert "css" not in config
    assert config["header_lines"] == ["{clinica} aqui"] and config["header_color"] == "#AABBCC"


def test_errors_come_by_field():
    with pytest.raises(ValidationError) as exc:
        service.clean_config({"title_color": "x", "logo_height": 1})
    assert set(exc.value.message_dict) == {"title_color", "logo_height"}


def test_old_saved_config_gets_new_defaults(team):
    branding = DocumentBranding(organization=team["org"], config={"title": "Antigo", "removido": 1})
    config = service.config_of(branding)
    assert config["title"] == "Antigo" and config["logo_height"] == 20 and "removido" not in config


# --- Texto e HTML ---------------------------------------------------------------------


def test_empty_variables_vanish_with_their_separator():
    values = {"clinica": "Espaço", "telefone": "", "endereco": "Rua"}
    assert layout.fill_text("{clinica} · {telefone} · {endereco}", values) == "Espaço · Rua"
    assert layout.fill_text("{telefone}", values) == ""


def identity(team, logo="", **config):
    return layout.Identity(
        config=service.clean_config(config), variables=service.branding_variables(team["org"]), logo=logo
    )


def html_of(team, logo="", **config):
    return layout.branded_html(identity=identity(team, logo, **config), number="DOC-1", body="<p>Corpo</p>", signature="")


def test_everything_typed_by_people_is_escaped(team):
    team["org"].name = "<script>alert(1)</script>"
    page = html_of(team, title="<img src=x onerror=1>", header_lines=["<b>a</b>"], footer_lines=["</style><script>"])
    assert "<script>" not in page and "<img src=x" not in page and "<b>a</b>" not in page
    assert page.count("</style>") == 1 and "&lt;img" in page
    assert "<script>" not in layout.branded_html(
        identity=identity(team), number="<script>", body="", signature=""
    ).replace("&lt;script&gt;", "")


def test_header_and_footer_options(team):
    page = html_of(team, header_lines=["CNPJ {cnpj}"], footer_lines=["{razao_social} · folha {pagina}"])
    for text in ("Espaço Fictício", "Rua Fictícia, 10", "(11) 3456-7890", "CNPJ 11.222.333/0001-81", "DOC-1"):
        assert text in page, text
    assert 'folha <span class="page-number"></span>' in page and "Página" not in page
    bare = html_of(team, show_address=False, show_phone=False, header_divider=False, footer_divider=False, page_numbers=True)
    assert "Rua Fictícia" not in bare and "3456-7890" not in bare and "0.4mm solid" not in bare
    assert 'Página <span class="page-number"></span> de <span class="page-total"></span>' in bare
    assert "background: #EEF0F7" in html_of(team, header_band=True) and "background:" not in bare
    assert "DejaVu Serif" in html_of(team, font="serif")


def test_taller_header_pushes_the_text_down(team):
    small, big = identity(team), identity(team, header_lines=["texto " * 26] * 4)
    assert layout.header_height(big) > layout.header_height(small) + 20
    logo = "data:image/png;base64,AA=="
    assert layout.header_height(identity(team, logo, logo_height=40)) >= 40
    assert layout.header_height(identity(team, logo, logo_height=40, logo_position="center")) >= 60
    assert layout.footer_height(identity(team, footer_lines=["a", "b"])) > layout.footer_height(identity(team))


# --- Documento gerado -----------------------------------------------------------------


def test_without_identity_documents_keep_the_default_layout(team):
    page = build_document_html(document(team))
    assert "brand-header" not in page and "<header>" in page


def test_template_variables_use_this_clinic_and_not_a_global_name(team):
    page = build_document_html(document(team))
    assert "Texto de Espaço Fictício." in page and "Elo Terapêutico" not in page


def test_saved_identity_applies_to_new_documents_only(team):
    old = document(team)
    generate_pdf(document=old, actor=team["therapist"])
    old.refresh_from_db()
    before = old.pdf_hash
    assert put(team, title="Título próprio").status_code == 200
    again = generate_pdf(document=old, actor=team["therapist"])
    assert again.pdf_hash == before
    assert "Título próprio" in build_document_html(document(team))


def test_template_that_hides_the_clinic_stays_plain(team):
    put(team, title="Título próprio")
    assert "brand-header" not in build_document_html(document(team, include_clinic_identification=False))


def test_reset_returns_to_default_and_keeps_the_logo(team):
    api(team).post(f"{URL}logo/", {"file": upload()}, format="multipart")
    put(team, title="Título próprio", logo_source="own")
    data = api(team).delete(URL).json()
    assert not data["is_active"] and data["config"] == data["defaults"] and data["has_own_logo"]
    assert "brand-header" not in build_document_html(document(team))


def test_generation_with_identity_produces_a_pdf(team):
    put(team, title="Título próprio", page_numbers=True)
    result = generate_pdf(document=document(team), actor=team["therapist"])
    assert result.status == GeneratedDocument.Status.COMPLETED
    with result.pdf_file.open("rb") as handle:
        assert handle.read(4) == b"%PDF"


# --- Logo -----------------------------------------------------------------------------


def test_logo_choice_and_missing_file(team):
    profile = team["org"].clinic_profile
    profile.logo.save("clinica.png", upload(), save=True)
    branding = DocumentBranding.objects.create(organization=team["org"])
    branding.logo.save("propria.png", upload(png("blue")), save=True)
    clinic = service.logo_data_uri(branding, service.clean_config({}))
    own = service.logo_data_uri(branding, service.clean_config({"logo_source": "own"}))
    assert clinic.startswith("data:image/png;base64,") and own.startswith("data:image/png") and clinic != own
    assert service.logo_data_uri(branding, service.clean_config({"logo_position": "none"})) == ""
    branding.logo.storage.delete(branding.logo.name)
    assert service.logo_data_uri(branding, service.clean_config({"logo_source": "own"})) == ""
    # A logo da clínica continua intacta.
    assert service.logo_data_uri(branding, service.clean_config({})) == clinic


def test_logo_upload_replaces_the_old_file(team, django_capture_on_commit_callbacks):
    client = api(team)
    with django_capture_on_commit_callbacks(execute=True):
        assert client.post(f"{URL}logo/", {"file": upload()}, format="multipart").json()["has_own_logo"]
    branding = DocumentBranding.objects.get()
    # Enviar a logo não liga a identidade sozinho.
    assert not branding.is_active
    old = branding.logo.name
    with django_capture_on_commit_callbacks(execute=True):
        client.post(f"{URL}logo/", {"file": upload(png("green"))}, format="multipart")
    branding.refresh_from_db()
    assert branding.logo.name != old and not branding.logo.storage.exists(old)
    served = client.get(f"{URL}logo/")
    assert served["Content-Type"] == "image/png"
    served.getvalue()  # ler até o fim libera o arquivo: o Windows não apaga arquivo aberto
    with django_capture_on_commit_callbacks(execute=True):
        assert client.delete(f"{URL}logo/").status_code == 204
    assert not branding.logo.storage.exists(branding.logo.name) and client.get(f"{URL}logo/").status_code == 404


@pytest.mark.parametrize("content", [b"<svg onload=alert(1)>", b"%PDF-1.4", b"", png(size=(10, 10))])
def test_invalid_logo_is_refused(team, content):
    file = SimpleUploadedFile("logo.png", content, content_type="image/png")
    assert api(team).post(f"{URL}logo/", {"file": file}, format="multipart").status_code == 400
    assert not DocumentBranding.objects.exclude(logo="").exists()


# --- Prévia, papéis e isolamento ------------------------------------------------------


@override_settings(PDF_ALLOW_DUMMY_FALLBACK=True)
def test_preview_saves_nothing(team):
    response = api(team).post(f"{URL}preview/", {"config": {"title": "Só na prévia"}}, format="json")
    assert response.status_code == 200 and response["Content-Type"] == "application/pdf"
    assert response["Cache-Control"] == "no-store" and response.content.startswith(b"%PDF")
    assert not DocumentBranding.objects.exists()
    assert api(team).post(f"{URL}preview/", {"config": {"font": "x"}}, format="json").status_code == 400


def test_preview_failure_does_not_leak_details(team, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("/caminho/secreto")

    monkeypatch.setattr("apps.documents.services.branding_preview.render_html_to_pdf", broken)
    response = api(team).post(f"{URL}preview/", {"config": {}}, format="json")
    assert response.status_code == 400 and b"secreto" not in response.content


def test_admin_changes_and_audit_has_no_values(team, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        assert put(team, "admin", title="Título que não vai ao log").status_code == 200
    log = AuditLog.objects.filter(action="UPDATE", user=team["admin"]).latest("pk")
    assert "Título" not in log.object_repr


@pytest.mark.parametrize(("who", "reads"), [("therapist", 200), ("viewer", 200), ("receptionist", 403), ("finance", 403)])
def test_roles_without_management_change_nothing(team, who, reads):
    client = api(team, who)
    response = client.get(URL)
    assert response.status_code == reads
    if reads == 200:
        assert response.json()["can_manage"] is False
    assert put(team, who, title="x").status_code == 403
    assert client.delete(URL).status_code == 403
    assert client.post(f"{URL}logo/", {"file": upload()}, format="multipart").status_code == 403
    assert client.delete(f"{URL}logo/").status_code == 403
    assert client.post(f"{URL}preview/", {"config": {}}, format="json").status_code == 403
    assert not DocumentBranding.objects.exists()


def test_other_clinic_has_its_own_identity(team):
    api(team).post(f"{URL}logo/", {"file": upload()}, format="multipart")
    put(team, title="Título da primeira")
    stranger = make_user("fora.identidade@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-identidade")
    OrganizationMembership.objects.filter(organization=other, user=stranger).update(role=Role.OWNER)
    client = client_for(stranger, other)
    data = client.get(URL).json()
    assert data["config"]["title"] == "" and not data["has_own_logo"] and data["variables"]["clinica"] == other.name
    assert client.get(f"{URL}logo/").status_code == 404
    client.put(URL, {"config": {"title": "Da outra"}}, format="json")
    assert api(team).get(URL).json()["config"]["title"] == "Título da primeira"


# --- Layout de verdade (só onde o WeasyPrint existe, como no CI e em produção) --------


def _texts(page):
    return [
        (box.text.strip(), box.position_y, box.position_y + box.height)
        for box in page._page_box.descendants()
        if getattr(box, "text", "").strip()
    ]


@pytest.mark.skipif(not PDF_ENGINE_AVAILABLE, reason="WeasyPrint indisponível neste sistema")
@pytest.mark.parametrize(
    "config",
    [
        {},
        {"logo_position": "center", "logo_height": 40, "header_band": True},
        {"logo_position": "right", "logo_height": 10},
        {
            "font": "serif",
            "title": "Um título comprido para forçar a quebra de linha no cabeçalho do documento emitido",
            "header_lines": ["Linha extra bem comprida " * 6] * 4,
            "footer_lines": ["Rodapé bem comprido " * 7] * 3,
        },
    ],
)
def test_header_and_footer_repeat_and_never_cover_the_text(team, config):
    logo = service.logo_data_uri(
        DocumentBranding(organization=team["org"], logo=None), service.clean_config({"logo_position": "none"})
    )
    team["org"].clinic_profile.logo.save("clinica.png", upload(), save=True)
    logo = logo or service.logo_data_uri(DocumentBranding(organization=team["org"]), service.clean_config(config))
    body = "".join(f"<p>Parágrafo {index} do corpo.</p>" for index in range(120))
    page_html = layout.branded_html(
        identity=identity(team, logo, page_numbers=True, **config), number="DOC-1", body=body, signature=""
    )
    pages = HTML(string=page_html).render().pages
    assert len(pages) > 1
    for number, page in enumerate(pages, start=1):
        texts = _texts(page)
        body_top = min(top for text, top, _ in texts if "Parágrafo" in text or "corpo" in text)
        body_bottom = max(bottom for text, _, bottom in texts if "Parágrafo" in text or "corpo" in text)
        everything = " ".join(text for text, _, _ in texts)
        assert "DOC-1" in everything
        assert f"Página {number} de {len(pages)}" in " ".join(everything.split())
        header = [bottom for text, top, bottom in texts if top < body_top]
        footer = [top for text, top, bottom in texts if top > body_bottom - 1]
        assert header and max(header) <= body_top, config
        assert footer and min(footer) >= body_bottom - 1, config
        # Nada sai da folha A4 (1123 px de altura).
        assert min(top for _, top, _ in texts) >= 0 and max(bottom for _, _, bottom in texts) <= 1123
