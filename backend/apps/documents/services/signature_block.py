"""Bloco de assinatura do PDF: traço sobre a linha, nome e dados de quem assina.

O traço já vem desenhado sobre a linha numa imagem só. Assim o WeasyPrint e o gerador simples
(sem CSS) mostram a mesma coisa.
"""

from __future__ import annotations

import html
from collections.abc import Iterable
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .signature_ink import on_the_line

SIGNATURE_CSS = """
.signature { margin-top: 12mm; text-align: center; page-break-inside: avoid; }
.signature p { margin: 0; text-align: center; line-height: 1.45; }
.signature font { font-size: inherit; color: inherit; }
.signature-ink { width: 80mm; height: auto; }
.signature-name { font-size: 10.5pt; }
.signature-meta { font-size: 8.5pt; color: #4a5568; }
"""


def local_time(value: datetime, organization) -> datetime:
    try:
        zone = ZoneInfo(organization.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("America/Sao_Paulo")
    return value.astimezone(zone)


def signature_block(*, name: str, lines: Iterable[str], ink: str = "") -> str:
    """``ink`` vazio deixa a linha em branco. Os textos são escapados aqui."""

    alt = "Assinatura" if ink else "Linha para assinatura"
    details = "".join(
        f'<br><font size="9" color="#4a5568"><span class="signature-meta">{html.escape(line, quote=True)}</span></font>'
        for line in lines
        if line
    )
    # A largura em número é a do gerador simples, em pontos (80 mm).
    return (
        '<div class="signature">'
        f'<p align="center"><img class="signature-ink" src="{on_the_line(ink)}" width="227" alt="{alt}"></p>'
        f'<p align="center"><b><span class="signature-name">{html.escape(name, quote=True)}</span></b>{details}</p>'
        "</div>"
    )
