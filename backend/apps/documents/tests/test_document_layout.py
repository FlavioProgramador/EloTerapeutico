"""Texto dos modelos salvo com HTML simples e o layout padrão do PDF."""

from types import SimpleNamespace

from apps.documents.services.pdf_generation import build_document_html
from apps.documents.services.placeholders import render_safe_markdown, simple_html_to_markdown


def test_simple_html_in_a_template_is_not_printed_as_tags():
    html = render_safe_markdown(
        "<p>Declaro que <strong>{{paciente.nome_completo}}</strong> compareceu.</p>\n<p>Outra&nbsp;linha</p>",
        {"paciente.nome_completo": "Paciente Fictícia"},
    )
    assert "&lt;p&gt;" not in html
    assert html == "<p>Declaro que <strong>Paciente Fictícia</strong> compareceu.</p>\n<p>Outra linha</p>"


def test_patient_values_are_never_turned_into_tags():
    html = render_safe_markdown("<p>{{paciente.nome_completo}}</p>", {"paciente.nome_completo": "<b>x</b>"})
    assert html == "<p>&lt;b&gt;x&lt;/b&gt;</p>"


def test_unknown_or_dangerous_tags_are_dropped():
    assert simple_html_to_markdown('<p>Oi<script>alert(1)</script></p><h1>T</h1><ul><li>a</li></ul>') == (
        "Oialert(1)\n# T\n- a"
    )
    assert simple_html_to_markdown("Texto a < b") == "Texto a < b"


def test_one_blank_line_separates_paragraphs_without_extra_space():
    assert render_safe_markdown("A\n\nB", {}) == "<p>A</p>\n<p>B</p>"
    assert render_safe_markdown("A\n\n\nB", {}) == "<p>A</p>\n<p>&nbsp;</p>\n<p>B</p>"


def _document(**extra):
    values = {
        "organization": None,
        "document_number": "DOC-2026-000001",
        "context_snapshot": '{"clinica.nome": "Espaço Fictício", "clinica.telefone": "(00) 0000-0000"}',
        "template_header_snapshot": "",
        "template_footer_snapshot": "",
        "rendered_content": "<h1>Atestado</h1>\n<p>Texto.</p>",
        "professional_name_snapshot": "Profissional Fictícia",
        "professional_registration_snapshot": "CRP 00/000000",
        "professional_signature": "",
        "professional_signed_at": None,
        "include_professional_identification_snapshot": True,
        "include_clinic_identification_snapshot": False,
    }
    return SimpleNamespace(**{**values, **extra})


def test_default_layout_has_title_signature_and_page_number():
    page = build_document_html(_document())
    assert '<h1 align="center">Atestado</h1>' in page
    assert 'class="signature"' in page and "Profissional Fictícia" in page and "CRP 00/000000" in page
    assert "counter(pages)" in page and "DOC-2026-000001" in page
    assert "Espaço Fictício" not in page  # o modelo dispensou a identificação da clínica


def test_default_layout_shows_the_clinic_when_the_template_asks(monkeypatch):
    monkeypatch.setattr("apps.documents.services.pdf_generation.active_branding", lambda organization: None)
    page = build_document_html(_document(include_clinic_identification_snapshot=True))
    assert "Espaço Fictício" in page and "(00) 0000-0000" in page


def test_signature_can_be_left_out():
    page = build_document_html(_document(include_professional_identification_snapshot=False))
    assert 'class="signature"' not in page
