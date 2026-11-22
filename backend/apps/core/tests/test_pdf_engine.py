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
