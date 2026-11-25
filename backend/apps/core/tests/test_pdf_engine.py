"""PDF em branco nunca sai em produção quando o WeasyPrint falta."""

from io import BytesIO
from unittest.mock import patch

import pytest
from django.test import override_settings

from apps.core.pdf_engine import PdfRendererUnavailable, _FallbackHTML
from apps.records.tests.test_clinical_capability_gate import _client, clinic  # noqa: F401


@override_settings(PDF_ALLOW_DUMMY_FALLBACK=False)
def test_fallback_falha_explicitamente_quando_nao_permitido():
    with pytest.raises(PdfRendererUnavailable):
        _FallbackHTML(string="<p>x</p>").write_pdf(BytesIO())
    with pytest.raises(PdfRendererUnavailable):
        _FallbackHTML(string="<p>x</p>").write_pdf()


@override_settings(PDF_ALLOW_DUMMY_FALLBACK=True)
def test_fallback_gera_pdf_minimo_em_desenvolvimento():
    buffer = BytesIO()
    _FallbackHTML(string="<p>x</p>").write_pdf(buffer)
    assert buffer.getvalue().startswith(b"%PDF")
    assert _FallbackHTML(string="<p>x</p>").write_pdf().startswith(b"%PDF")


def test_producao_nunca_permite_pdf_vazio():
    source = open("config/settings/production.py", encoding="utf-8").read()
    assert "PDF_ALLOW_DUMMY_FALLBACK = False" in source


@pytest.mark.django_db
@override_settings(PDF_ALLOW_DUMMY_FALLBACK=False)
@patch("apps.records.api.views.clinical_views.HTML", _FallbackHTML)
def test_exportacao_do_prontuario_responde_503_sem_motor_de_pdf(clinic):  # noqa: F811
    organization, therapist, patient, _ = clinic
    response = _client(therapist, organization).get(
        f"/api/v1/records/patients/{patient.pk}/export-pdf/"
    )
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "PDF_UNAVAILABLE"


_SAMPLE_DOCUMENT = """<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<style>body { font-family: sans-serif; } .meta { color: #64748b; }</style>
</head><body>
<header><p>Consultório Exemplo — Rua Fictícia, 100</p></header>
<div class="meta">Documento DOC-0001</div>
<main><h1>Declaração de comparecimento</h1>
<p>Declaro que <strong>Paciente Fictício</strong> compareceu à sessão “das 14h às 15h”.</p>
<ul><li>Item um</li><li>Item dois…</li></ul>
<table><tr><th>Data</th><th>Horário</th></tr><tr><td>01/02/2026</td><td>14:00</td></tr></table>
</main>
<div class="signature"><div class="signature-line"></div><strong>Profissional Fictício</strong><br>CRP 00/000000</div>
<footer><p>Rodapé de exemplo</p></footer>
</body></html>"""


@override_settings(PDF_ALLOW_DUMMY_FALLBACK=True)
def test_fallback_desenha_o_conteudo_real_do_documento():
    pdf = _FallbackHTML(string=_SAMPLE_DOCUMENT).write_pdf()

    assert pdf.startswith(b"%PDF")
    assert pdf != b"%PDF-1.4\n1 0 obj\n<<\n/Type /Catalog\n>>\nendobj\ntrailer\n<<\n/Root 1 0 R\n>>\n%%EOF"
    assert b"/Type /Page" in pdf
    assert len(pdf) > 1000


def test_html_simplificado_remove_css_e_mantem_texto():
    from apps.core.pdf_engine import _simplify_html

    simple = _simplify_html(_SAMPLE_DOCUMENT)

    assert "font-family" not in simple
    assert "<style" not in simple and "class=" not in simple
    assert "<b>Paciente Fictício</b>" in simple
    assert "Consultório Exemplo - Rua Fictícia" in simple
    assert '"das 14h às 15h"' in simple


@override_settings(PDF_ALLOW_DUMMY_FALLBACK=True)
def test_fallback_aguenta_html_fora_do_padrao():
    pdf = _FallbackHTML(string="<p>aberto <b>sem fechar <table><td>x</p>").write_pdf()

    assert pdf.startswith(b"%PDF")
    assert b"/Type /Page" in pdf
