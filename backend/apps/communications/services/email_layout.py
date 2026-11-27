"""Layout dos e-mails do sistema (convites, avisos da conta).

HTML em tabelas e estilos inline, que é o que os clientes de e-mail (Gmail,
Outlook, Apple Mail) entendem. Todo texto passa por ``escape``: nada vindo do
usuário vira HTML.
"""

from __future__ import annotations

from django.utils.html import escape

BRAND = "#e2712b"
INK = "#0d0d0c"
MUTED = "#74746e"
PAPER = "#f3f3f0"
LINE = "#e4e4df"


def _logo() -> str:
    # Dois anéis entrelaçados (o "elo"), em tabela para funcionar sem imagem.
    return (
        f'<span style="display:inline-block;width:18px;height:18px;border:2.5px solid {INK};'
        f'border-radius:50%;vertical-align:middle"></span>'
        f'<span style="display:inline-block;width:18px;height:18px;border:2.5px solid {BRAND};'
        f'border-radius:50%;vertical-align:middle;margin-left:-8px"></span>'
        f'<span style="font-size:20px;font-weight:700;letter-spacing:-0.04em;color:{INK};'
        f'vertical-align:middle;margin-left:8px">elo</span>'
    )


def render_branded_email(
    *,
    title: str,
    paragraphs: list[str],
    cta_label: str | None = None,
    cta_url: str | None = None,
    details: list[tuple[str, str]] | None = None,
    footer_note: str = "",
    preheader: str = "",
) -> str:
    """Monta o HTML completo de um e-mail com a identidade do Elo."""

    rows = "".join(
        f'<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#2b2b28">{escape(text)}</p>'
        for text in paragraphs
    )
    details_html = ""
    if details:
        items = "".join(
            f'<tr><td style="padding:8px 0;font-size:13px;color:{MUTED};width:42%">{escape(label)}</td>'
            f'<td style="padding:8px 0;font-size:14px;color:{INK};font-weight:600">{escape(value)}</td></tr>'
            for label, value in details
        )
        details_html = (
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            f'style="margin:6px 0 22px;border-top:1px solid {LINE};border-bottom:1px solid {LINE}">{items}</table>'
        )
    button = ""
    fallback = ""
    if cta_label and cta_url:
        safe_url = escape(cta_url)
        button = (
            f'<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px">'
            f'<tr><td style="border-radius:999px;background:{INK}">'
            f'<a href="{safe_url}" style="display:inline-block;padding:14px 26px;font-size:15px;'
            f'font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px">'
            f'{escape(cta_label)} &nbsp;<span style="color:{BRAND}">&#9679;</span></a></td></tr></table>'
        )
        fallback = (
            f'<p style="margin:0 0 6px;font-size:12px;color:{MUTED}">Se o botão não funcionar, copie e cole este endereço no navegador:</p>'
            f'<p style="margin:0 0 18px;font-size:12px;word-break:break-all"><a href="{safe_url}" style="color:{BRAND}">{safe_url}</a></p>'
        )
    note = (
        f'<p style="margin:18px 0 0;padding-top:16px;border-top:1px solid {LINE};font-size:12px;'
        f'line-height:1.55;color:{MUTED}">{escape(footer_note)}</p>'
        if footer_note
        else ""
    )
    return (
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>{escape(title)}</title></head>"
        f'<body style="margin:0;padding:0;background:{PAPER};font-family:Helvetica,Arial,sans-serif">'
        f'<div style="display:none;max-height:0;overflow:hidden;opacity:0">{escape(preheader)}</div>'
        f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{PAPER};padding:32px 12px">'
        '<tr><td align="center">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">'
        f'<tr><td style="padding:0 6px 18px">{_logo()}</td></tr>'
        f'<tr><td style="background:#ffffff;border:1px solid {LINE};border-radius:16px;padding:32px 30px">'
        f'<div style="width:36px;height:4px;border-radius:4px;background:{BRAND};margin-bottom:20px"></div>'
        f'<h1 style="margin:0 0 16px;font-size:24px;line-height:1.2;letter-spacing:-0.02em;color:{INK}">{escape(title)}</h1>'
        f"{rows}{details_html}{button}{fallback}{note}"
        "</td></tr>"
        f'<tr><td style="padding:18px 6px 0;font-size:11px;line-height:1.6;color:{MUTED}">'
        "Elo Terapêutico · gestão de consultório para terapeutas.<br>"
        "Você recebeu esta mensagem por causa de uma ação na sua conta ou equipe."
        "</td></tr>"
        "</table></td></tr></table></body></html>"
    )
