"""Ponto único de acesso ao WeasyPrint.

Sem as bibliotecas nativas (Pango/GObject), o WeasyPrint não importa. Em
desenvolvimento e testes isso é comum no Windows, então, quando
``PDF_ALLOW_DUMMY_FALLBACK=True``, o conteúdo é desenhado por um gerador simples
em Python puro (fpdf2: texto, listas e tabelas, sem o CSS) ou, se ele também
faltar, sai um PDF mínimo de substituição. Em produção a configuração é sempre
``False``: gerar um prontuário ou documento sem o layout oficial sem avisar
ninguém é pior do que falhar, então ``write_pdf`` levanta
``PdfRendererUnavailable`` e cada fluxo devolve um erro explícito.
"""

from __future__ import annotations

import html as html_lib
import logging
import re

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


_BLOCK_TAGS = (
    "div|section|article|header|footer|main|aside|nav|figure|figcaption|"
    "dl|dt|dd|address|form|fieldset|legend|label"
)
_TEXT_REPLACEMENTS = {
    "—": "-",
    "–": "-",
    "‘": "'",
    "’": "'",
    "“": '"',
    "”": '"',
    "•": "-",
    "…": "...",
    " ": " ",
    "→": "->",
    "✓": "x",
}


def _latin1(text: str) -> str:
    """As fontes embutidas do PDF cobrem Latin-1, o que inclui os acentos."""

    for source, target in _TEXT_REPLACEMENTS.items():
        text = text.replace(source, target)
    return text.encode("latin-1", "replace").decode("latin-1")


def _simplify_html(markup: str) -> str:
    """Reduz o HTML ao subconjunto que o fpdf2 entende, sem CSS nem imagens (menos a assinatura)."""

    flags = re.S | re.I
    text = re.sub(r"<!--.*?-->", "", markup, flags=re.S)
    text = re.sub(r"<!doctype[^>]*>", "", text, flags=re.I)
    text = re.sub(r"<(head|style|script|svg|noscript)\b.*?</\1>", "", text, flags=flags)
    body = re.search(r"<body[^>]*>(.*)</body>", text, flags=flags)
    if body:
        text = body.group(1)
    text = re.sub(r"</?(html|body|span|small|mark|abbr|time|sup|sub)\b[^>]*>", "", text, flags=re.I)
    # Só a imagem da assinatura fica: ela já vem embutida e no tamanho certo.
    text = re.sub(r'<img\b(?![^>]*\bclass="signature-ink")[^>]*>', "", text, flags=re.I)
    text = re.sub(r"<(/?)strong\b[^>]*>", r"<\1b>", text, flags=re.I)
    text = re.sub(r"<(/?)em\b[^>]*>", r"<\1i>", text, flags=re.I)
    text = re.sub(rf"<({_BLOCK_TAGS})\b[^>]*>", "", text, flags=re.I)
    text = re.sub(rf"</({_BLOCK_TAGS})>", "<br>", text, flags=re.I)
    # Classe, estilo e acessibilidade não têm efeito no gerador simples.
    text = re.sub(
        r"\s(class|style|id|data-[\w-]+|aria-[\w-]+|role)=(\"[^\"]*\"|'[^']*')",
        "",
        text,
        flags=re.I,
    )
    text = re.sub(r"(\s*<br\s*/?>\s*){3,}", "<br><br>", text, flags=re.I)
    return _latin1(text.strip())


def _plain_text(markup: str) -> str:
    text = re.sub(r"<(head|style|script)\b.*?</\1>", "", markup, flags=re.S | re.I)
    text = re.sub(r"<br\s*/?>|</(p|div|h\d|li|tr|section)>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\n\s*\n(\s*\n)+", "\n\n", html_lib.unescape(text))
    return _latin1(text.strip())


def _render_simple_pdf(markup: str) -> bytes | None:
    """Desenha o conteúdo com fpdf2. ``None`` se o pacote não estiver instalado."""

    try:
        from fpdf import FPDF
    except ImportError:
        return None

    def build(write) -> bytes:
        pdf = FPDF(format="A4")
        pdf.set_margins(18, 18, 18)
        pdf.set_auto_page_break(auto=True, margin=18)
        pdf.add_page()
        pdf.set_font("Helvetica", size=11)
        write(pdf)
        return bytes(pdf.output())

    try:
        from fpdf.fonts import FontFace

        ink = (23, 32, 51)  # mesma cor do texto no layout do WeasyPrint
        tag_styles = {
            tag: FontFace(color=ink, emphasis="B", size_pt=size)
            for tag, size in (("h1", 18), ("h2", 14), ("h3", 12), ("h4", 11))
        }
        return build(
            lambda pdf: pdf.write_html(_simplify_html(markup), tag_styles=tag_styles)
        )
    except ImportError:
        return build(lambda pdf: pdf.write_html(_simplify_html(markup)))
    except Exception as exc:  # HTML fora do subconjunto suportado: só o texto
        logger.warning("pdf_simple_html_failed", extra={"error_type": exc.__class__.__name__})
        return build(lambda pdf: pdf.multi_cell(0, 6, _plain_text(markup)))


class _FallbackHTML:
    """Substituto do ``weasyprint.HTML`` para ambientes sem bibliotecas nativas."""

    def __init__(self, string=None, url_fetcher=None, **kwargs):
        self.string = string

    def write_pdf(self, target=None, **kwargs):
        if not getattr(settings, "PDF_ALLOW_DUMMY_FALLBACK", False):
            logger.error("Geração de PDF solicitada sem WeasyPrint instalado.")
            raise PdfRendererUnavailable("O mecanismo de geração de PDF não está disponível.")
        content = _render_simple_pdf(self.string or "")
        if content is None:
            logger.warning("Gerando PDF vazio de substituição (WeasyPrint e fpdf2 indisponíveis).")
            content = _DUMMY_PDF
        if target is None:
            return content
        if hasattr(target, "write"):
            target.write(content)
            return None
        with open(target, "wb") as file_handle:
            file_handle.write(content)
        return None


HTML = _WeasyHTML if _WeasyHTML is not None else _FallbackHTML

__all__ = ["HTML", "PDF_ENGINE_AVAILABLE", "PdfRendererUnavailable"]
