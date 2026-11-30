"""PDF de exemplo da identidade, pelo mesmo gerador dos documentos reais."""

from __future__ import annotations

import logging
from typing import Any

from django.core.exceptions import ValidationError

from apps.documents.infrastructure.pdf.renderer import render_html_to_pdf
from apps.documents.services.branded_layout import sample_html

logger = logging.getLogger(__name__)


def preview_pdf(branding, config: dict[str, Any]) -> bytes:
    try:
        return render_html_to_pdf(sample_html(branding, config))
    except Exception as exc:
        logger.warning("document_branding_preview_failed", extra={"reason": exc.__class__.__name__})
        raise ValidationError({"config": "Não foi possível gerar o PDF de exemplo agora."}) from exc
