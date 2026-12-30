"""Exportação dos dados de um paciente (acesso e portabilidade da LGPD).

O arquivo é montado em memória e entregue na resposta: nada fica salvo no
servidor. O prontuário só entra para quem pode abri-lo, e evoluções
confidenciais seguem a mesma regra da tela.
"""

from __future__ import annotations

import io
import json
import zipfile
from datetime import date, datetime
from decimal import Decimal
from html import escape
from typing import Any

from django.utils import timezone

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import has_capability, is_limited

from ..models import Patient
from .access_control import can_access_clinical_record
from .data_export_fields import (
    ANAMNESIS_FIELDS,
    ANAMNESIS_PROFILE_FIELDS,
    EVOLUTION_FIELDS,
    GOAL_FIELDS,
    PROFILE_FIELDS,
    Fields,
)
from .registration import ADDRESS_FIELDS, clinic_display_name

SECTIONS = ("profile", "agenda", "finances", "records")

Row = dict[str, Any]
Blocks = list[tuple[str, list[Row]]]


def allowed_sections(user, patient: Patient, membership: OrganizationMembership) -> set[str]:
    allowed = {"profile"}
    if has_capability(membership, "scheduling.view"):
        allowed.add("agenda")
    if has_capability(membership, "finances.view"):
        allowed.add("finances")
    if can_access_clinical_record(user, patient, membership=membership) and has_capability(
        membership, "records.export"
    ):
        allowed.add("records")
    return allowed


def _value(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return timezone.localtime(value).strftime("%d/%m/%Y %H:%M")
    if isinstance(value, date):
        return value.strftime("%d/%m/%Y")
    if isinstance(value, Decimal):
        return f"{value:.2f}".replace(".", ",")
    if isinstance(value, list):
        return ", ".join(str(item) for item in value)
    return value


def _row(obj: Any, fields: Fields) -> Row:
    """Campos preenchidos do objeto, com o texto das opções no lugar do código."""

    row: Row = {}
    for name, label in fields:
        display = getattr(obj, f"get_{name}_display", None)
        value = display() if display else getattr(obj, name)
        if value not in (None, "", "{}"):
            row[label] = _value(value)
    return row


def _profile(patient: Patient) -> Blocks:
    row = _row(patient, PROFILE_FIELDS)
    row["Profissional responsável"] = patient.therapist.full_name
    if patient.tags:
        row["Etiquetas"] = _value(patient.tags)
    address = patient.address if isinstance(patient.address, dict) else {}
    row.update({label: address[key] for key, label in ADDRESS_FIELDS if address.get(key)})
    return [("Cadastro", [row])]


def _agenda(patient: Patient, own: dict[str, Any]) -> Blocks:
    from apps.scheduling.models import Appointment

    rows = [
        {
            "Início": _value(item.start_time),
            "Término": _value(item.end_time),
            "Situação": item.get_status_display(),
            "Tipo": item.type_label,
            "Modalidade": item.get_modality_display(),
            "Profissional": item.therapist.full_name,
        }
        for item in Appointment.objects.filter(organization=patient.organization, patient=patient, **own)
        .select_related("therapist", "service_type")
        .order_by("start_time")
    ]
    return [("Agenda", rows)]


def _finances(patient: Patient, own: dict[str, Any]) -> Blocks:
    from apps.finances.models import FinancialTransaction

    rows = [
        {
            "Vencimento": _value(item.due_date),
            "Descrição": item.description,
            "Valor (R$)": _value(item.amount),
            "Recebido (R$)": _value(item.paid_amount),
            "Situação": item.get_payment_status_display(),
            "Forma de pagamento": item.get_payment_method_display() if item.payment_method else "",
            "Pago em": _value(item.paid_at),
        }
        for item in FinancialTransaction.objects.filter(
            organization=patient.organization, patient=patient, **own
        ).order_by("due_date", "pk")
    ]
    return [("Financeiro", rows)]


def _evolution_rows(patient: Patient, actor) -> list[Row]:
    from apps.records.models import Evolution
    from apps.records.services.evolution_security import has_explicit_records_permission

    sees_confidential = has_explicit_records_permission(actor, "view_confidential_evolution")
    evolutions = (
        Evolution.objects.filter(organization=patient.organization, patient=patient)
        .select_related("created_by", "clinical_data")
        .prefetch_related("addenda__created_by")
        .order_by("session_date", "created_at")
    )
    rows: list[Row] = []
    for item in evolutions:
        if item.is_confidential and not sees_confidential and item.created_by_id != actor.pk:
            continue
        row: Row = {"Sessão": _value(item.session_date), "Profissional": item.created_by.full_name}
        if item.cid10:
            row["CID-10"] = item.cid10
        if item.content:
            row["Registro"] = item.content
        clinical = getattr(item, "clinical_data", None)
        if clinical is not None:
            row.update(_row(clinical, EVOLUTION_FIELDS))
        for addendum in item.addenda.all():
            row[f"Aditivo de {_value(addendum.created_at)} (#{addendum.pk})"] = (
                f"{addendum.reason}\n{addendum.content} ({addendum.created_by.full_name})"
            )
        rows.append(row)
    return rows


def _add(row: Row, label: str, value: Any) -> None:
    """Perguntas com o mesmo texto não podem apagar a resposta uma da outra."""

    key, count = label, 2
    while key in row:
        key, count = f"{label} ({count})", count + 1
    row[key] = _value(value)


def _form_rows(patient: Patient) -> list[Row]:
    from apps.forms.models import FormSubmission
    from apps.records.models import ClinicalFormResponse

    rows: list[Row] = []
    submissions = (
        FormSubmission.objects.filter(
            organization=patient.organization,
            patient=patient,
            status__in=[FormSubmission.Status.SUBMITTED, FormSubmission.Status.REVIEWED],
        )
        .select_related("form")
        .prefetch_related("answers__field")
        .order_by("submitted_at")
    )
    for submission in submissions:
        row: Row = {"Formulário": submission.form.name, "Respondido em": _value(submission.submitted_at)}
        if submission.score is not None:
            row["Pontuação"] = f"{submission.score} ({submission.score_band})"
        for answer in submission.answers.all():
            _add(row, answer.field.label, answer.value)
        rows.append(row)
    # Respostas antigas do prontuário, guardadas com a cópia das perguntas.
    for response in ClinicalFormResponse.objects.filter(organization=patient.organization, patient=patient):
        row = {"Formulário": response.form_name, "Respondido em": _value(response.completed_at)}
        snapshot = response.form_snapshot or {}
        options = {str(option.get("value")): option.get("label") for option in snapshot.get("options", [])}
        for question in snapshot.get("questions", []):
            value = (response.answers or {}).get(str(question.get("id")))
            if value is not None:
                _add(row, str(question.get("label")), options.get(str(value), value))
        rows.append(row)
    return rows


def _records(patient: Patient, actor) -> Blocks:
    from apps.documents.models import GeneratedDocument
    from apps.records.models import Anamnesis, ClinicalDocument, PatientTask, TreatmentGoal

    tenant = {"organization": patient.organization, "patient": patient}
    anamnesis_row: Row = {}
    anamnesis = Anamnesis.objects.filter(**tenant).first()
    if anamnesis is not None:
        anamnesis_row = _row(anamnesis, ANAMNESIS_FIELDS)
        profile = getattr(anamnesis, "profile", None)
        if profile is not None:
            anamnesis_row.update(_row(profile, ANAMNESIS_PROFILE_FIELDS))
    return [
        ("Anamnese", [anamnesis_row] if anamnesis_row else []),
        ("Evoluções", _evolution_rows(patient, actor)),
        ("Metas", [_row(goal, GOAL_FIELDS) for goal in TreatmentGoal.objects.filter(**tenant)]),
        (
            "Tarefas",
            [
                {
                    "Tarefa": item.title,
                    "Orientação": item.instructions,
                    "Prazo": _value(item.due_date),
                    "Enviada em": _value(item.created_at),
                    "Feita em": _value(item.done_at),
                    "Comentário do paciente": item.comment,
                }
                for item in PatientTask.objects.filter(**tenant)
            ],
        ),
        ("Formulários", _form_rows(patient)),
        (
            "Arquivos anexados (só a lista)",
            [
                {"Arquivo": item.original_name, "Categoria": item.get_category_display(), "Data": _value(item.created_at)}
                for item in ClinicalDocument.objects.filter(**tenant, deleted_at__isnull=True)
            ],
        ),
        (
            "Documentos emitidos (só a lista)",
            [
                {"Documento": item.title, "Número": item.document_number, "Data": _value(item.created_at), "Assinado em": _value(item.signed_at)}
                for item in GeneratedDocument.objects.filter(**tenant)
            ],
        ),
    ]


def collect_patient_data(*, patient: Patient, sections: set[str], actor, membership) -> Blocks:
    """Corta, aqui também, o que o papel não alcança: o serviço não confia na view."""

    sections = sections & allowed_sections(actor, patient, membership)
    # O terapeuta da equipe só vê as próprias sessões e cobranças.
    own = {"therapist": actor} if is_limited(membership, "patients") else {}
    blocks: Blocks = []
    if "profile" in sections:
        blocks += _profile(patient)
    if "agenda" in sections:
        blocks += _agenda(patient, own)
    if "finances" in sections:
        blocks += _finances(patient, own)
    if "records" in sections:
        blocks += _records(patient, actor)
    return blocks


_STYLE = """
body{font:15px/1.6 system-ui,sans-serif;color:#1d2430;max-width:820px;margin:40px auto;padding:0 20px}
h1{font-size:26px;margin:0}h2{font-size:18px;margin:36px 0 8px;border-bottom:2px solid #7c6ff0;padding-bottom:4px}
dl{border:1px solid #e1e4ea;border-radius:12px;padding:14px 18px;margin:10px 0;break-inside:avoid-page}
dt{font-size:12px;color:#667085;margin-top:8px}dt:first-child{margin-top:0}
dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.muted{color:#667085;font-size:13px}
"""


def render_html(*, patient: Patient, blocks: Blocks, generated_at: str) -> str:
    parts: list[str] = []
    for title, rows in blocks:
        parts.append(f"<h2>{escape(title)}</h2>")
        if not rows:
            parts.append('<p class="muted">Nada registrado.</p>')
        for row in rows:
            items = "".join(f"<dt>{escape(str(key))}</dt><dd>{escape(str(value))}</dd>" for key, value in row.items())
            parts.append(f"<dl>{items}</dl>")
    return (
        '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>Dados do paciente</title><style>{_STYLE}</style></head><body>"
        f"<h1>{escape(patient.full_name)}</h1>"
        f'<p class="muted">{escape(clinic_display_name(patient.organization))} · gerado em {escape(generated_at)} · '
        "contém dados pessoais e de saúde: guarde em local seguro.</p>"
        f"{''.join(parts)}</body></html>"
    )


def build_patient_archive(*, patient: Patient, sections: set[str], actor, membership) -> bytes:
    """ZIP com uma versão para ler e imprimir (HTML) e outra para sistemas (JSON)."""

    blocks = collect_patient_data(patient=patient, sections=sections, actor=actor, membership=membership)
    generated_at = timezone.localtime().strftime("%d/%m/%Y %H:%M")
    data = {"gerado_em": generated_at, **dict(blocks)}
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(
            "dados-do-paciente.html", render_html(patient=patient, blocks=blocks, generated_at=generated_at)
        )
        archive.writestr("dados-do-paciente.json", json.dumps(data, ensure_ascii=False, indent=2, default=str))
    return buffer.getvalue()
