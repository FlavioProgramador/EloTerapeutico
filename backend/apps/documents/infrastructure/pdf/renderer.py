"""Adapter técnico para conversão de HTML em PDF."""

from __future__ import annotations

from apps.core.pdf_engine import HTML


def render_html_to_pdf(html_content: str, *, renderer_cls=HTML) -> bytes:
    """Converte HTML previamente sanitizado em bytes de PDF."""

    return renderer_cls(string=html_content).write_pdf()
