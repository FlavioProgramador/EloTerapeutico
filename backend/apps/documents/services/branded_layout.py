"""HTML dos documentos com a identidade da clínica.

Cabeçalho e rodapé são elementos corridos (``position: running``): o WeasyPrint
os repete em todas as páginas. A margem da página é calculada pela altura deles,
para o texto nunca passar por baixo.
"""

from __future__ import annotations

import html
import math
import re
from dataclasses import dataclass
from typing import Any

from apps.documents.services.branding import VARIABLE, branding_variables, config_of, logo_data_uri

FONTS = {"sans": "'DejaVu Sans', Helvetica, Arial, sans-serif", "serif": "'DejaVu Serif', Georgia, 'Times New Roman', serif"}
PAGE_EDGE = 12  # mm entre a borda do papel e o cabeçalho ou rodapé
COUNTERS = {"pagina": '<span class="page-number"></span>', "total_paginas": '<span class="page-total"></span>'}


@dataclass(frozen=True)
class Identity:
    config: dict[str, Any]
    variables: dict[str, str]
    logo: str

    @classmethod
    def load(cls, branding, config: dict[str, Any] | None = None) -> Identity:
        config = config or config_of(branding)
        return cls(
            config=config,
            variables=branding_variables(branding.organization),
            logo=logo_data_uri(branding, config),
        )


def fill_text(text: str, variables: dict[str, str]) -> str:
    """Troca as variáveis; as vazias somem junto com o separador que sobraria."""

    filled = VARIABLE.sub(lambda match: variables.get(match.group(1), match.group(0)), text)
    filled = re.sub(r"\s*([·|])(\s*[·|])+\s*", r" \1 ", filled)
    return " ".join(filled.strip(" ·|").split())


def header_texts(config: dict[str, Any], variables: dict[str, str]) -> tuple[str, list[str]]:
    title = fill_text(config["title"], variables) or variables["clinica"]
    lines = []
    if config["show_address"]:
        lines.append(variables["endereco"])
    if config["show_phone"]:
        lines.append(variables["telefone"])
    lines += [fill_text(line, variables) for line in config["header_lines"]]
    return title, [line for line in lines if line]


def _footer_line(text: str, variables: dict[str, str]) -> str:
    """Escapa o texto e só então coloca os contadores de página."""

    escaped = html.escape(fill_text(text, {**variables, "pagina": "{pagina}", "total_paginas": "{total_paginas}"}))
    for name, counter in COUNTERS.items():
        escaped = escaped.replace(f"{{{name}}}", counter)
    return escaped


def footer_lines(config: dict[str, Any], variables: dict[str, str]) -> list[str]:
    lines = [_footer_line(text, variables) for text in config["footer_lines"]]
    if config["page_numbers"]:
        lines.append(_footer_line("Página {pagina} de {total_paginas}", variables))
    return [line for line in lines if line]


def _rows(text: str, per_row: int) -> int:
    return max(1, math.ceil(len(text) / per_row))


def header_height(identity: Identity) -> float:
    """Altura estimada, em mm, com folga para textos que quebram linha."""

    config = identity.config
    title, lines = header_texts(config, identity.variables)
    beside = bool(identity.logo) and config["logo_position"] in ("left", "right")
    per_title, per_line = (40, 62) if beside else (54, 86)
    text = _rows(title, per_title) * 7 + sum(_rows(line, per_line) for line in lines) * 4.6
    logo = config["logo_height"] if identity.logo else 0
    height = max(text, logo) if beside else text + (logo + 2 if logo else 0)
    return height + (8 if config["header_band"] else 0) + 4


def footer_height(identity: Identity) -> float:
    # A linha do número do documento sempre existe.
    lines = footer_lines(identity.config, identity.variables)
    return 5 + sum(_rows(re.sub(r"<[^>]+>", "00", line), 92) for line in lines) * 4.2 + 3


def _header_html(identity: Identity) -> str:
    config = identity.config
    title, lines = header_texts(config, identity.variables)
    texts = f'<div class="brand-title">{html.escape(title)}</div>' + "".join(
        f'<div class="brand-line">{html.escape(line)}</div>' for line in lines
    )
    logo = f'<img class="brand-logo" src="{identity.logo}" alt="">' if identity.logo else ""
    if not logo:
        return f'<div class="brand-header">{texts}</div>'
    if config["logo_position"] == "center":
        return f'<div class="brand-header brand-center"><div>{logo}</div>{texts}</div>'
    cells = [f'<td class="brand-logo-cell">{logo}</td>', f"<td>{texts}</td>"]
    if config["logo_position"] == "right":
        cells.reverse()
    return f'<div class="brand-header"><table class="brand-table"><tr>{"".join(cells)}</tr></table></div>'


def _style(identity: Identity) -> str:
    c = identity.config
    top = PAGE_EDGE + header_height(identity) + 5
    bottom = PAGE_EDGE + footer_height(identity) + 4
    band = (
        f"background: {c['header_band_color']}; padding: 4mm; border-radius: 2mm;" if c["header_band"] else ""
    )
    header_line = f"border-bottom: 0.4mm solid {c['header_divider_color']};" if c["header_divider"] else ""
    footer_line = f"border-top: 0.4mm solid {c['footer_divider_color']};" if c["footer_divider"] else ""
    align = "center" if not identity.logo and c["logo_position"] == "center" else c["logo_position"]
    text_align = "center" if align == "center" else "left"
    logo_pad = "padding-left: 5mm; text-align: right;" if c["logo_position"] == "right" else "padding-right: 5mm;"
    return f"""
@page {{
  size: A4; margin: {top:.1f}mm 20mm {bottom:.1f}mm;
  @top-left {{ content: element(brand-header); width: 100%; vertical-align: top; padding-top: {PAGE_EDGE}mm; }}
  @bottom-left {{ content: element(brand-footer); width: 100%; vertical-align: bottom; padding-bottom: {PAGE_EDGE}mm; }}
}}
body {{ font-family: {FONTS[c['font']]}; color: #172033; font-size: 11pt; line-height: 1.55; margin: 0; }}
.brand-header {{ position: running(brand-header); color: {c['header_color']}; line-height: 1.3; text-align: {text_align}; {header_line} padding-bottom: 2mm; {band} }}
.brand-footer {{ position: running(brand-footer); color: {c['footer_color']}; font-size: 8pt; line-height: 1.4; text-align: {c['footer_align']}; {footer_line} padding-top: 2mm; }}
.brand-title {{ font-size: 14pt; font-weight: bold; }} .brand-line {{ font-size: 9pt; }}
.brand-logo {{ height: {c['logo_height']}mm; max-width: 70mm; object-fit: contain; }}
.brand-table {{ border-collapse: collapse; width: 100%; }} .brand-table td {{ padding: 0; vertical-align: middle; }}
.brand-table .brand-logo-cell {{ width: 1%; white-space: nowrap; {logo_pad} }}
.page-number::after {{ content: counter(page); }} .page-total::after {{ content: counter(pages); }}
h1, h2, h3 {{ color: {c['title_color']}; }}
h1 {{ font-size: 18pt; margin: 0 0 16px; }} h2 {{ font-size: 14pt; margin: 18px 0 8px; }} h3 {{ font-size: 12pt; margin: 14px 0 6px; }}
p {{ margin: 0 0 10px; }} li {{ margin-bottom: 5px; }} .page-break {{ page-break-before: always; }}
.template-header {{ color: #475569; margin-bottom: 18px; }}
.template-footer {{ color: #64748b; font-size: 9pt; margin-top: 28px; }}
p {{ text-align: justify; }}
.signature {{ margin-top: 22mm; text-align: center; page-break-inside: avoid; line-height: 1.4; }}
.signature .rule {{ display: block; width: 75mm; margin: 0 auto 2.5mm; border-top: 0.3mm solid #1f2633; font-size: 0; line-height: 0; color: transparent; }}
.signature .registration {{ font-size: 9pt; color: #4a5568; }}
h1 {{ text-align: center; }} .after-title {{ display: none; }}
"""


def branded_html(*, identity: Identity, number: str, body: str, signature: str, header: str = "", footer: str = "") -> str:
    """``number`` é texto; ``body``, ``signature``, ``header`` e ``footer`` já chegam sanitizados."""

    lines = [*footer_lines(identity.config, identity.variables), html.escape(number)]
    footer_html = "".join(f"<div>{line}</div>" for line in lines if line)
    return (
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        f"<style>{_style(identity)}</style></head><body>"
        f'{_header_html(identity)}<div class="brand-footer">{footer_html}</div>'
        + (f'<div class="template-header">{header}</div>' if header else "")
        + f"<main>{body}</main>{signature}"
        + (f'<div class="template-footer">{footer}</div>' if footer else "")
        + "</body></html>"
    )


SAMPLE_BODY = (
    "<h1>Declaração de comparecimento</h1>"
    "<p>Declaro, para os devidos fins, que a pessoa atendida compareceu a esta clínica na data de hoje.</p>"
    "<p>Este é um texto de exemplo para conferir o cabeçalho e o rodapé. "
    "O texto real vem do modelo escolhido ao gerar o documento.</p>"
)


def sample_html(branding, config: dict[str, Any]) -> str:
    return branded_html(
        identity=Identity.load(branding, config),
        number="Documento de exemplo",
        body=SAMPLE_BODY,
        signature='<div class="signature"><div class="signature-line"></div><strong>Nome do profissional</strong></div>',
    )
