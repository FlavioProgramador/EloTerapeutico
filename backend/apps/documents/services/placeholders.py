"""Whitelist e renderização segura dos marcadores de documentos."""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any

from django.conf import settings
from django.core.exceptions import ValidationError
from django.utils import timezone

PLACEHOLDER_PATTERN = re.compile(r"{{\s*([a-zA-Z0-9_.]+)\s*}}")
MAX_TEMPLATE_LENGTH = 50_000


@dataclass(frozen=True)
class PlaceholderDefinition:
    key: str
    label: str
    group: str
    description: str


PLACEHOLDER_DEFINITIONS = (
    PlaceholderDefinition("paciente.nome", "Nome do paciente", "Paciente", "Nome preferencial do paciente."),
    PlaceholderDefinition("paciente.nome_completo", "Nome completo", "Paciente", "Nome civil completo."),
    PlaceholderDefinition("paciente.nome_social", "Nome social", "Paciente", "Nome social, quando informado."),
    PlaceholderDefinition("paciente.cpf", "CPF", "Paciente", "CPF formatado do paciente."),
    PlaceholderDefinition("paciente.data_nascimento", "Data de nascimento", "Paciente", "Data no formato brasileiro."),
    PlaceholderDefinition("paciente.idade", "Idade", "Paciente", "Idade calculada na data de emissão."),
    PlaceholderDefinition("paciente.responsavel_nome", "Responsável legal", "Paciente", "Nome do responsável legal."),
    PlaceholderDefinition(
        "profissional.nome",
        "Nome do profissional",
        "Profissional",
        "Nome completo do profissional emissor.",
    ),
    PlaceholderDefinition(
        "profissional.registro_profissional",
        "Registro profissional",
        "Profissional",
        "Número de registro cadastrado.",
    ),
    PlaceholderDefinition("profissional.especialidade", "Especialidade", "Profissional", "Especialidade cadastrada."),
    PlaceholderDefinition("clinica.nome", "Nome da clínica", "Clínica", "Nome em Configurações, Clínica."),
    PlaceholderDefinition("clinica.endereco", "Endereço da clínica", "Clínica", "Endereço em Configurações, Clínica."),
    PlaceholderDefinition("clinica.telefone", "Telefone da clínica", "Clínica", "Telefone em Configurações, Clínica."),
    PlaceholderDefinition("sessao.data", "Data da sessão", "Sessão", "Data da sessão, para documento emitido pela agenda."),
    PlaceholderDefinition("sessao.horario", "Horário da sessão", "Sessão", "Início e término, como 14h às 14h50."),
    PlaceholderDefinition("sessao.modalidade", "Modalidade da sessão", "Sessão", "Presencial, online ou híbrida."),
    PlaceholderDefinition("sessao.valor", "Valor da sessão", "Sessão", "Valor cobrado pela sessão, como R$ 150,00."),
    PlaceholderDefinition(
        "documento.data_emissao",
        "Data de emissão",
        "Documento",
        "Data atual no formato brasileiro.",
    ),
    PlaceholderDefinition(
        "documento.local_emissao",
        "Local de emissão",
        "Documento",
        "Local informado no momento da geração.",
    ),
    PlaceholderDefinition(
        "documento.numero",
        "Número do documento",
        "Documento",
        "Identificador único dentro do escopo do profissional.",
    ),
)

ALLOWED_PLACEHOLDERS = {definition.key for definition in PLACEHOLDER_DEFINITIONS}
SESSION_PREFIX = "sessao."


def list_placeholders() -> list[dict[str, str]]:
    return [
        {
            "key": definition.key,
            "token": "{{" + definition.key + "}}",
            "label": definition.label,
            "group": definition.group,
            "description": definition.description,
        }
        for definition in PLACEHOLDER_DEFINITIONS
    ]


def extract_placeholders(content: str) -> set[str]:
    return set(PLACEHOLDER_PATTERN.findall(content or ""))


def validate_template_content(content: str) -> str:
    content = (content or "").strip()
    if not content:
        raise ValidationError("O conteúdo do template é obrigatório.")
    if len(content) > MAX_TEMPLATE_LENGTH:
        raise ValidationError(f"O conteúdo deve possuir no máximo {MAX_TEMPLATE_LENGTH} caracteres.")
    unknown = sorted(extract_placeholders(content) - ALLOWED_PLACEHOLDERS)
    if unknown:
        raise ValidationError("Marcadores não reconhecidos: " + ", ".join(f"{{{{{item}}}}}" for item in unknown))
    return content


def uses_session(*contents: str) -> bool:
    """O modelo usa dados da sessão: sem ela, o documento sairia com campos vazios."""

    return any(key.startswith(SESSION_PREFIX) for content in contents for key in extract_placeholders(content))


def _format_time(value) -> str:
    return f"{value.hour}h" if value.minute == 0 else f"{value.hour}h{value.minute:02d}"


def session_context(appointment) -> dict[str, str]:
    if appointment is None:
        return {"sessao.data": "", "sessao.horario": "", "sessao.modalidade": "", "sessao.valor": ""}
    start = timezone.localtime(appointment.start_time)
    end = timezone.localtime(appointment.end_time)
    return {
        "sessao.data": _format_date(start.date()),
        "sessao.horario": f"{_format_time(start)} às {_format_time(end)}",
        "sessao.modalidade": appointment.get_modality_display().lower(),
        "sessao.valor": format_money(appointment.session_value),
    }


def format_money(value) -> str:
    """R$ no formato brasileiro (R$ 1.234,50); vazio quando não há valor."""

    if value is None:
        return ""
    integer, cents = f"{Decimal(value):,.2f}".split(".")
    return f"R$ {integer.replace(',', '.')},{cents}"


def _format_date(value: date | None) -> str:
    return value.strftime("%d/%m/%Y") if value else ""


def _clinic_context(organization) -> dict[str, str]:
    """Dados da clínica do documento; a configuração do ambiente só cobre o que faltar."""

    name = address = phone = ""
    if organization is not None:
        from apps.organizations.selectors.clinic import get_clinic_profile
        from apps.users.services.settings import format_address

        name, phone = organization.name, organization.phone
        address = format_address(get_clinic_profile(organization).address)
    return {
        "clinica.nome": name or getattr(settings, "DOCUMENT_CLINIC_NAME", "Elo Terapêutico"),
        "clinica.endereco": address or getattr(settings, "DOCUMENT_CLINIC_ADDRESS", ""),
        "clinica.telefone": phone or getattr(settings, "DOCUMENT_CLINIC_PHONE", ""),
    }


def build_document_context(
    *, patient, professional, document_number: str, local_emissao: str = "", appointment=None
) -> dict[str, str]:
    """Monta apenas os valores explicitamente autorizados pela whitelist."""

    today = timezone.localdate()
    return {
        "paciente.nome": patient.display_name,
        "paciente.nome_completo": patient.full_name,
        "paciente.nome_social": patient.social_name or "",
        "paciente.cpf": patient.formatted_cpf,
        "paciente.data_nascimento": _format_date(patient.birth_date),
        "paciente.idade": str(patient.age) if patient.age is not None else "",
        "paciente.responsavel_nome": patient.guardian_name or "",
        "profissional.nome": professional.full_name,
        "profissional.registro_profissional": professional.crp_number or "",
        "profissional.especialidade": professional.specialty or "",
        **_clinic_context(patient.organization),
        **session_context(appointment),
        "documento.data_emissao": _format_date(today),
        "documento.local_emissao": local_emissao.strip(),
        "documento.numero": document_number,
    }


def replace_placeholders(content: str, context: dict[str, Any]) -> str:
    validate_template_content(content)

    def replace(match: re.Match[str]) -> str:
        key = match.group(1)
        return str(context.get(key, ""))

    return PLACEHOLDER_PATTERN.sub(replace, content)


_SIMPLE_HTML = re.compile(r"</?(p|br|div|strong|b|em|i|h[1-3]|ul|ol|li)\b[^>]*>", re.I)
_HTML_TO_MARKDOWN = (
    (r"<br\s*/?>", "\n"),
    (r"</(p|div|h[1-3]|li|ul|ol)>", "\n"),
    (r"<h1\b[^>]*>", "# "),
    (r"<h2\b[^>]*>", "## "),
    (r"<h3\b[^>]*>", "### "),
    (r"<li\b[^>]*>", "- "),
    (r"</?(strong|b)\b[^>]*>", "**"),
    (r"</?(em|i)\b[^>]*>", "*"),
    (r"<[^>]+>", ""),
)


def simple_html_to_markdown(content: str) -> str:
    """Modelos salvos com HTML simples (``<p>``, ``<strong>``...) viram o markdown do gerador.

    Só o texto do modelo passa por aqui, antes dos marcadores: o que vem do paciente
    nunca vira tag. Qualquer tag fora da lista é removida, e o resultado ainda é escapado.
    """

    if not _SIMPLE_HTML.search(content):
        return content
    text = content
    for pattern, replacement in _HTML_TO_MARKDOWN:
        text = re.sub(pattern, replacement, text, flags=re.I)
    text = html.unescape(text).replace("\xa0", " ")
    lines = [line.strip() for line in text.splitlines()]
    return re.sub(r"\n{2,}", "\n", "\n".join(lines)).strip()


def render_safe_markdown(content: str, context: dict[str, Any]) -> str:
    """Renderizador deliberadamente limitado: sem HTML bruto, scripts ou avaliação dinâmica."""

    text = replace_placeholders(simple_html_to_markdown(content), context)
    escaped = html.escape(text, quote=True)
    lines = escaped.splitlines()
    rendered: list[str] = []
    list_open = False
    previous_blank = False

    def close_list() -> None:
        nonlocal list_open
        if list_open:
            rendered.append("</ul>")
            list_open = False

    for raw_line in lines:
        line = raw_line.strip()
        was_blank, previous_blank = previous_blank, not line
        if line == "[[QUEBRA_DE_PAGINA]]":
            close_list()
            rendered.append('<div class="page-break"></div>')
            continue
        if line.startswith("### "):
            close_list()
            rendered.append(f"<h3>{line[4:]}</h3>")
            continue
        if line.startswith("## "):
            close_list()
            rendered.append(f"<h2>{line[3:]}</h2>")
            continue
        if line.startswith("# "):
            close_list()
            rendered.append(f"<h1>{line[2:]}</h1>")
            continue
        if line.startswith(("- ", "* ")):
            if not list_open:
                rendered.append("<ul>")
                list_open = True
            rendered.append(f"<li>{line[2:]}</li>")
            continue
        close_list()
        if not line:
            # Uma linha em branco só separa parágrafos (a margem já faz isso);
            # a partir da segunda seguida vira espaço de verdade.
            if was_blank:
                rendered.append("<p>&nbsp;</p>")
            continue
        rendered.append(f"<p>{line}</p>")

    close_list()
    output = "\n".join(rendered)
    output = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", output)
    output = re.sub(r"(?<!\*)\*(.+?)\*(?!\*)", r"<em>\1</em>", output)
    return output


def sample_document_context(organization=None) -> dict[str, str]:
    return {
        "paciente.nome": "Nome do paciente",
        "paciente.nome_completo": "Nome completo do paciente",
        "paciente.nome_social": "",
        "paciente.cpf": "000.000.000-00",
        "paciente.data_nascimento": "01/01/2000",
        "paciente.idade": "26",
        "paciente.responsavel_nome": "Nome do responsável",
        "profissional.nome": "Nome do profissional",
        "profissional.registro_profissional": "00/000000",
        "profissional.especialidade": "Especialidade",
        **_clinic_context(organization),
        "sessao.data": _format_date(timezone.localdate()),
        "sessao.horario": "14h às 14h50",
        "sessao.modalidade": "presencial",
        "sessao.valor": "R$ 150,00",
        "documento.data_emissao": _format_date(timezone.localdate()),
        "documento.local_emissao": "Cidade/UF",
        "documento.numero": "DOC-AAAA-000000",
    }
