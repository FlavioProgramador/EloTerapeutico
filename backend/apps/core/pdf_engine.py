"""Ponto único de acesso ao WeasyPrint.

Sem as bibliotecas nativas (Pango/GObject), o WeasyPrint não importa. Em
desenvolvimento e testes isso é comum no Windows, então um PDF mínimo de
substituição é aceito quando ``PDF_ALLOW_DUMMY_FALLBACK=True``. Em produção a
configuração é sempre ``False``: gerar um prontuário ou documento em branco sem
avisar ninguém é pior do que falhar, então ``write_pdf`` levanta
``PdfRendererUnavailable`` e cada fluxo devolve um erro explícito.
"""

from __future__ import annotations

import logging

from django.conf import settings

logger = logging.getLogger(__name__)

_DUMMY_PDF = (
    b"%PDF-1.4\n1 0 obj\n<<\n/Type /Catalog\n>>\nendobj\n"
    b"trailer\n<<\n/Root 1 0 R\n>>\n%%EOF"
)


class PdfRendererUnavailable(RuntimeError):
    """O mecanismo de PDF não está instalado neste ambiente."""


try:
    from weasyprint import HTML as _WeasyHTML

    PDF_ENGINE_AVAILABLE = True
except (ImportError, OSError):
    _WeasyHTML = None
    PDF_ENGINE_AVAILABLE = False
    logger.warning(
        "WeasyPrint indisponível (bibliotecas Pango/GObject ausentes); "
        "geração de PDF só funciona com PDF_ALLOW_DUMMY_FALLBACK=True."
    )


class _FallbackHTML:
    """Substituto do ``weasyprint.HTML`` para ambientes sem bibliotecas nativas."""

    def __init__(self, string=None, url_fetcher=None, **kwargs):
        self.string = string

    def write_pdf(self, target=None, **kwargs):
        if not getattr(settings, "PDF_ALLOW_DUMMY_FALLBACK", False):
            logger.error("Geração de PDF solicitada sem WeasyPrint instalado.")
            raise PdfRendererUnavailable("O mecanismo de geração de PDF não está disponível.")
        logger.warning("Gerando PDF vazio de substituição (WeasyPrint indisponível).")
        if target is None:
            return _DUMMY_PDF
        if hasattr(target, "write"):
            target.write(_DUMMY_PDF)
            return None
        with open(target, "wb") as file_handle:
            file_handle.write(_DUMMY_PDF)
        return None


HTML = _WeasyHTML if _WeasyHTML is not None else _FallbackHTML

__all__ = ["HTML", "PDF_ENGINE_AVAILABLE", "PdfRendererUnavailable"]
