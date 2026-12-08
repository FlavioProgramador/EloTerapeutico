"""Ferramentas da Lia: consultas sob demanda e propostas de ação.

Consultas leem dados com o mesmo recorte das telas (clínica, papel e
terapeuta) e devolvem texto com pacientes como ``[P1]``. Nada clínico entra:
prontuário, evoluções, respostas de formulário, texto de documentos e de
mensagens ficam de fora.

Ações nunca são executadas aqui. A ferramenta só monta uma *proposta*
(resumo + dados no formato da API da tela correspondente). O terapeuta vê o
cartão, pode ajustar e confirma; a tela então chama a rota de sempre, com as
permissões, validações e auditoria de sempre.
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
from typing import Any

from django.utils import timezone

from apps.organizations.models import OrganizationMembership
from apps.organizations.permissions import is_limited
from apps.organizations.permissions.capabilities import has_capability

from .context import WEEKDAYS, PatientTokens, _money, available_sources
from .help import search_help

MAX_ROWS = 60
MAX_RANGE_DAYS = 400


class ToolError(ValueError):
    """Erro de uso da ferramenta: o texto volta para a Lia corrigir o pedido."""


@dataclass
class ToolContext:
    user: Any
    organization: Any
    membership: OrganizationMembership
    tokens: PatientTokens
    sources: set[str]
    actions: list[dict] = field(default_factory=list)

    def can(self, capability: str) -> bool:
        return has_capability(self.membership, capability)


@dataclass(frozen=True)
class Tool:
    name: str
    description: str
    parameters: dict
    run: Callable[[ToolContext, dict], str]
    source: str | None
    capability: str | None
    status: str
    is_action: bool = False

    def spec(self) -> dict:
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }


# --- utilitários -----------------------------------------------------------


def fold(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text or "")
    return "".join(char for char in normalized if not unicodedata.combining(char)).lower()


def _date(value, label: str, *, default: date | None = None) -> date:
    if not value:
        if default is None:
            raise ToolError(f"Informe {label} no formato AAAA-MM-DD.")
        return default
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError as exc:
        raise ToolError(f"{label} inválida: use AAAA-MM-DD.") from exc


def _time(value) -> time:
    match = re.fullmatch(r"(\d{1,2})[:h](\d{2})?", str(value or "").strip().lower())
    if not match:
        raise ToolError("Hora inválida: use HH:MM, por exemplo 14:30.")
    hour, minute = int(match.group(1)), int(match.group(2) or 0)
    if hour > 23 or minute > 59:
        raise ToolError("Hora inválida: use HH:MM, por exemplo 14:30.")
    return time(hour, minute)


def _range(args: dict, *, back: int = 0, ahead: int = 30) -> tuple[date, date]:
    today = timezone.localdate()
    start = _date(args.get("de"), "a data inicial", default=today - timedelta(days=back))
    end = _date(args.get("ate"), "a data final", default=today + timedelta(days=ahead))
    if end < start:
        start, end = end, start
    if (end - start).days > MAX_RANGE_DAYS:
        raise ToolError("Período longo demais: use até 13 meses.")
    return start, end


def _aware(day: date, moment: time = time(0, 0)) -> datetime:
    return timezone.make_aware(datetime.combine(day, moment))


def _when(value: datetime) -> str:
    local = timezone.localtime(value)
    return f"{WEEKDAYS[local.weekday()]} {local:%d/%m/%Y %H:%M}"


def _patients(ctx: ToolContext):
    from apps.patients.selectors.patients import patients_accessible_to

    return patients_accessible_to(ctx.user, organization=ctx.organization, membership=ctx.membership)


def _appointments(ctx: ToolContext):
    """Mesmo recorte da agenda (ScopedAgendaMixin)."""

    from apps.scheduling.models import Appointment

    queryset = Appointment.objects.filter(organization=ctx.organization)
    if is_limited(ctx.membership, "scheduling"):
        queryset = queryset.filter(therapist=ctx.user)
    return queryset


def _transactions(ctx: ToolContext):
    from apps.finances.selectors.financial_transactions import transactions_accessible_to

    return transactions_accessible_to(ctx.user, organization=ctx.organization, membership=ctx.membership)


def _patient(ctx: ToolContext, value, *, required: bool = True):
    """Aceita "P3" ou "[P3]" e confere se a pessoa pode ver o paciente."""

    raw = str(value or "").strip().strip("[]").upper()
    if not raw:
        if required:
            raise ToolError("Informe o paciente pelo marcador, por exemplo P3. Use buscar_paciente se precisar.")
        return None
    patient_id = ctx.tokens.refs.get(raw)
    patient = _patients(ctx).filter(pk=patient_id).first() if patient_id else None
    if patient is None:
        raise ToolError(f"Paciente {raw} não encontrado. Use buscar_paciente para achar o marcador certo.")
    return patient


def _appointment(ctx: ToolContext, value):
    try:
        pk = int(str(value).strip().lstrip("#"))
    except (TypeError, ValueError) as exc:
        raise ToolError("Informe o número da sessão (campo id de listar_sessoes).") from exc
    appointment = _appointments(ctx).filter(pk=pk).select_related("patient").first()
    if appointment is None:
        raise ToolError(f"Sessão {pk} não encontrada na sua agenda.")
    return appointment


def _amount(value) -> Decimal:
    text = str(value or "").strip().replace("R$", "").replace(" ", "")
    if "," in text:
        text = text.replace(".", "").replace(",", ".")
    try:
        amount = Decimal(text).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError) as exc:
        raise ToolError("Valor inválido: use número, por exemplo 150.00.") from exc
    if amount <= 0 or amount > Decimal("9999999.99"):
        raise ToolError("O valor precisa ser maior que zero.")
    return amount


def _propose(ctx: ToolContext, *, kind: str, title: str, summary: list[str], payload: dict, target=None) -> str:
    action = {
        "id": uuid.uuid4().hex[:12],
        "kind": kind,
        "title": title,
        "summary": summary,
        "payload": payload,
        "target": target,
        "status": "proposed",
    }
    ctx.actions.append(action)
    return (
        f"Proposta criada ({title}). Ela aparece para o terapeuta como um cartão com botão "
        "Confirmar; nada foi feito ainda. Diga em uma frase o que vai acontecer se ele confirmar."
    )


# --- consultas -------------------------------------------------------------


def buscar_paciente(ctx: ToolContext, args: dict) -> str:
    from apps.patients.models import Patient

    needle = fold(str(args.get("nome") or "").strip())
    if len(needle) < 2:
        raise ToolError("Informe pelo menos duas letras do nome.")
    rows = []
    now = timezone.now()
    for patient in _patients(ctx).order_by("full_name")[:2000]:
        if needle not in fold(patient.full_name) and needle not in fold(patient.social_name or ""):
            continue
        appointments = _appointments(ctx).filter(patient=patient)
        upcoming = appointments.filter(start_time__gte=now).exclude(status="cancelled").order_by("start_time").first()
        last = appointments.filter(start_time__lt=now).order_by("-start_time").first()
        status = "ativo" if patient.status == Patient.Status.ACTIVE else patient.get_status_display().lower()
        rows.append(
            f"- {ctx.tokens.token(patient.pk)} · {status}"
            + (f" · próxima sessão {_when(upcoming.start_time)} (id {upcoming.pk})" if upcoming else " · sem sessão marcada")
            + (f" · última {timezone.localtime(last.start_time):%d/%m/%Y}" if last else "")
        )
        if len(rows) >= 8:
            break
    if not rows:
        return "Nenhum paciente com esse nome."
    return "Pacientes encontrados (o terapeuta vê os nomes no lugar dos marcadores):\n" + "\n".join(rows)


def listar_sessoes(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    start, end = _range(args, back=0, ahead=7)
    queryset = _appointments(ctx).filter(start_time__gte=_aware(start), start_time__lt=_aware(end + timedelta(days=1)))
    if args.get("paciente"):
        queryset = queryset.filter(patient=_patient(ctx, args["paciente"]))
    status = str(args.get("situacao") or "").strip()
    if status:
        if status not in dict(Appointment.Status.choices):
            raise ToolError("Situação inválida.")
        queryset = queryset.filter(status=status)
    total = queryset.count()
    rows = [
        f"- id {item.pk} · {_when(item.start_time)}-{timezone.localtime(item.end_time):%H:%M} · "
        f"{ctx.tokens.token(item.patient_id)} · {item.get_status_display()} · {item.get_modality_display()}"
        for item in queryset.order_by("start_time")[:MAX_ROWS]
    ]
    header = f"Sessões de {start:%d/%m/%Y} a {end:%d/%m/%Y}: {total}"
    if not rows:
        return header + ". Nenhuma."
    more = f"\n- … e mais {total - len(rows)}." if total > len(rows) else ""
    return header + "\n" + "\n".join(rows) + more


def comparecimento(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    start, end = _range(args, back=90, ahead=0)
    queryset = _appointments(ctx).filter(start_time__gte=_aware(start), start_time__lt=_aware(end + timedelta(days=1)))
    if args.get("paciente"):
        queryset = queryset.filter(patient=_patient(ctx, args["paciente"]))
    counts = Counter(queryset.values_list("status", flat=True))
    labels = dict(Appointment.Status.choices)
    done = counts.get("completed", 0)
    missed = counts.get("missed", 0)
    rate = round(done * 100 / (done + missed)) if done + missed else None
    by_status = ", ".join(f"{str(labels.get(k, k)).lower()}: {v}" for k, v in counts.most_common()) or "nenhuma sessão"
    text = f"De {start:%d/%m/%Y} a {end:%d/%m/%Y}: {by_status}."
    if rate is not None:
        text += f" Comparecimento (realizadas sobre realizadas + faltas): {rate}%."
    return text


def resumo_semanal(ctx: ToolContext, args: dict) -> str:
    from .weekly import build_weekly_summary, weekly_text

    # O financeiro só entra se a pessoa deixou a Lia consultá-lo nesta conversa.
    allowed = {item["key"] for item in available_sources(ctx.membership)} & ctx.sources
    sections = {"sessions", "current", "patients", "forms"}
    if "financeiro" in allowed:
        sections.add("finances")
    if "pacientes" not in allowed:
        sections.discard("patients")
    if "formularios" not in allowed:
        sections.discard("forms")
    data = build_weekly_summary(
        user=ctx.user, organization=ctx.organization, membership=ctx.membership, sections=sections
    )
    return weekly_text(data)


def resumo_financeiro(ctx: ToolContext, args: dict) -> str:
    from apps.finances.selectors import financial_summary

    today = timezone.localdate()
    start, end = _range({"de": args.get("de") or today.replace(day=1), "ate": args.get("ate") or today}, ahead=0)
    summary = financial_summary(
        user=ctx.user, organization=ctx.organization, membership=ctx.membership, start_date=start, end_date=end
    )
    return (
        f"Financeiro de {start:%d/%m/%Y} a {end:%d/%m/%Y}: recebido {_money(summary['received'])} "
        f"({summary['received_count']} pagamentos); despesas pagas {_money(summary['paid_expenses'])}; "
        f"a receber {_money(summary['receivable'])}; a pagar {_money(summary['payable'])}; "
        f"vencido {_money(summary['overdue'])}."
    )


def listar_cobrancas(ctx: ToolContext, args: dict) -> str:
    from apps.finances.models import FinancialTransaction

    today = timezone.localdate()
    kind = str(args.get("situacao") or "abertas")
    queryset = _transactions(ctx).filter(transaction_type=FinancialTransaction.TransactionType.INCOME)
    open_states = [FinancialTransaction.PaymentStatus.PENDING, FinancialTransaction.PaymentStatus.PARTIAL]
    if kind == "vencidas":
        queryset = queryset.filter(payment_status__in=open_states, due_date__lt=today)
    elif kind == "pagas":
        start, end = _range(args, back=30, ahead=0)
        queryset = queryset.filter(payment_status=FinancialTransaction.PaymentStatus.PAID, paid_at__date__gte=start, paid_at__date__lte=end)
    else:
        queryset = queryset.filter(payment_status__in=open_states)
    if args.get("paciente"):
        queryset = queryset.filter(patient=_patient(ctx, args["paciente"]))
    total = queryset.count()
    rows = []
    for row in queryset.order_by("due_date")[:MAX_ROWS]:
        late = " (vencida)" if row.due_date and row.due_date < today and row.payment_status in open_states else ""
        due = f"vence {row.due_date:%d/%m/%Y}" if row.due_date else "sem vencimento"
        rows.append(
            f"- {ctx.tokens.token(row.patient_id)} · {_money((row.amount or 0) - (row.paid_amount or 0) if row.payment_status in open_states else row.amount)} · "
            f"{due}{late} · {row.get_payment_status_display()}"
        )
    if not rows:
        return f"Nenhuma cobrança ({kind})."
    more = f"\n- … e mais {total - len(rows)}." if total > len(rows) else ""
    return f"Cobranças ({kind}): {total}\n" + "\n".join(rows) + more


def historico_paciente(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    token = ctx.tokens.token(patient.pk)
    lines = [f"Histórico administrativo de {token} (sem dados clínicos):"]
    if ctx.can("scheduling.view"):
        year_ago = timezone.now() - timedelta(days=365)
        sessions = _appointments(ctx).filter(patient=patient)
        counts = Counter(sessions.filter(start_time__gte=year_ago).values_list("status", flat=True))
        from apps.scheduling.models import Appointment

        labels = dict(Appointment.Status.choices)
        lines.append(
            "- Sessões nos últimos 12 meses: "
            + (", ".join(f"{str(labels.get(k, k)).lower()}: {v}" for k, v in counts.most_common()) or "nenhuma")
        )
        now = timezone.now()
        last = sessions.filter(start_time__lt=now, status="completed").order_by("-start_time").first()
        upcoming = sessions.filter(start_time__gte=now).exclude(status="cancelled").order_by("start_time").first()
        lines.append(f"- Última sessão realizada: {_when(last.start_time) if last else 'nenhuma'}")
        lines.append(
            f"- Próxima sessão: {_when(upcoming.start_time) + f' (id {upcoming.pk})' if upcoming else 'nenhuma marcada'}"
        )
    if ctx.can("finances.view"):
        from apps.finances.models import FinancialTransaction

        open_rows = _transactions(ctx).filter(
            patient=patient,
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            payment_status__in=[FinancialTransaction.PaymentStatus.PENDING, FinancialTransaction.PaymentStatus.PARTIAL],
        )
        total = sum(((row.amount or 0) - (row.paid_amount or 0) for row in open_rows), Decimal("0"))
        late = open_rows.filter(due_date__lt=timezone.localdate()).count()
        lines.append(f"- Em aberto: {_money(total)} em {open_rows.count()} cobrança(s), {late} vencida(s)")
    if patient.session_value:
        lines.append(f"- Valor da sessão no cadastro: {_money(patient.session_value)}")
    if ctx.can("forms.view"):
        from apps.forms.models import FormSubmission
        from apps.forms.selectors.submissions import submissions_for_user

        pending = submissions_for_user(user=ctx.user, organization=ctx.organization).filter(
            patient=patient, status=FormSubmission.Status.DRAFT
        )
        lines.append(f"- Formulários enviados sem resposta: {pending.count()}")
    return "\n".join(lines)


def pacientes_sem_retorno(ctx: ToolContext, args: dict) -> str:
    from apps.patients.models import Patient

    try:
        days = max(7, min(365, int(args.get("dias") or 30)))
    except (TypeError, ValueError):
        days = 30
    now = timezone.now()
    since = now - timedelta(days=days)
    appointments = _appointments(ctx)
    recent = set(appointments.filter(start_time__gte=since).values_list("patient_id", flat=True))
    rows = []
    for patient in _patients(ctx).filter(status=Patient.Status.ACTIVE).exclude(pk__in=recent).order_by("full_name")[:500]:
        last = appointments.filter(patient=patient, start_time__lt=now).order_by("-start_time").first()
        rows.append(
            f"- {ctx.tokens.token(patient.pk)} · última sessão "
            + (f"{timezone.localtime(last.start_time):%d/%m/%Y}" if last else "nunca")
        )
        if len(rows) >= MAX_ROWS:
            break
    if not rows:
        return f"Todos os pacientes ativos tiveram ou têm sessão nos últimos {days} dias."
    return f"Pacientes ativos sem sessão há mais de {days} dias e sem nada marcado: {len(rows)}\n" + "\n".join(rows)


def ajuda_sistema(ctx: ToolContext, args: dict) -> str:
    return search_help(str(args.get("pergunta") or ""))


# --- propostas de ação -----------------------------------------------------


def propor_agendamento(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    patient = _patient(ctx, args.get("paciente"))
    day = _date(args.get("data"), "a data")
    moment = _time(args.get("hora"))
    start = _aware(day, moment)
    if start < timezone.now():
        raise ToolError("Esse horário já passou. Confirme a data com o terapeuta.")
    therapist: Any = (
        ctx.user if is_limited(ctx.membership, "scheduling") else (patient.therapist or ctx.user)
    )
    try:
        minutes = int(args.get("duracao_minutos") or getattr(therapist, "default_session_duration", 0) or 50)
    except (TypeError, ValueError):
        minutes = 50
    minutes = max(15, min(240, minutes))
    end = start + timedelta(minutes=minutes)
    modality = "online" if str(args.get("modalidade") or "").lower().startswith("on") else "in_person"
    value = patient.session_value or getattr(therapist, "default_session_value", None) or Decimal("0")
    conflict = (
        _appointments(ctx)
        .filter(therapist=therapist, start_time__lt=end, end_time__gt=start)
        .exclude(status__in=[Appointment.Status.CANCELLED, Appointment.Status.RESCHEDULED])
        .first()
    )
    summary = [
        f"Paciente: {ctx.tokens.token(patient.pk)}",
        f"Quando: {_when(start)} até {timezone.localtime(end):%H:%M} ({minutes} min)",
        f"Modalidade: {dict(Appointment.Modality.choices)[modality]}",
        f"Valor: {_money(value)}",
    ]
    if conflict:
        summary.append(f"Atenção: já existe sessão nesse horário (id {conflict.pk}, {ctx.tokens.token(conflict.patient_id)}).")
    return _propose(
        ctx,
        kind="agendar",
        title="Agendar sessão",
        summary=summary,
        payload={
            "patient": patient.pk,
            "therapist": therapist.pk,
            "start_time": start.isoformat(),
            "end_time": end.isoformat(),
            "modality": modality,
            "appointment_type": "psychotherapy",
            "session_value": f"{Decimal(value):.2f}",
        },
    )


def propor_remarcacao(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    appointment = _appointment(ctx, args.get("sessao_id"))
    if appointment.status in {Appointment.Status.COMPLETED, Appointment.Status.MISSED, Appointment.Status.CANCELLED}:
        raise ToolError("Essa sessão já foi finalizada ou cancelada e não pode ser remarcada.")
    start = _aware(_date(args.get("data"), "a nova data"), _time(args.get("hora")))
    if start < timezone.now():
        raise ToolError("O novo horário já passou.")
    end = start + (appointment.end_time - appointment.start_time)
    conflict = (
        _appointments(ctx)
        .filter(therapist=appointment.therapist, start_time__lt=end, end_time__gt=start)
        .exclude(pk=appointment.pk)
        .exclude(status__in=[Appointment.Status.CANCELLED, Appointment.Status.RESCHEDULED])
        .first()
    )
    summary = [
        f"Paciente: {ctx.tokens.token(appointment.patient_id)}",
        f"De: {_when(appointment.start_time)}",
        f"Para: {_when(start)} até {timezone.localtime(end):%H:%M}",
    ]
    if conflict:
        summary.append(f"Atenção: já existe sessão nesse horário (id {conflict.pk}).")
    return _propose(
        ctx,
        kind="remarcar",
        title="Remarcar sessão",
        summary=summary,
        payload={"start_time": start.isoformat(), "end_time": end.isoformat()},
        target=appointment.pk,
    )


def propor_cancelamento(ctx: ToolContext, args: dict) -> str:
    from apps.scheduling.models import Appointment

    appointment = _appointment(ctx, args.get("sessao_id"))
    if appointment.status in {Appointment.Status.COMPLETED, Appointment.Status.MISSED, Appointment.Status.CANCELLED}:
        raise ToolError("Essa sessão já foi finalizada ou cancelada.")
    reason = " ".join(str(args.get("motivo") or "").split())[:200] or "Desmarcada a pedido"
    return _propose(
        ctx,
        kind="cancelar",
        title="Desmarcar sessão",
        summary=[
            f"Paciente: {ctx.tokens.token(appointment.patient_id)}",
            f"Sessão: {_when(appointment.start_time)}",
            f"Motivo: {reason}",
        ],
        payload={"cancellation_reason": reason},
        target=appointment.pk,
    )


def propor_cobranca(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    amount = _amount(args.get("valor") or patient.session_value)
    due = _date(args.get("vencimento"), "o vencimento", default=timezone.localdate())
    description = " ".join(str(args.get("descricao") or "").split())[:255] or "Sessão de psicoterapia"
    return _propose(
        ctx,
        kind="cobrar",
        title="Gerar cobrança",
        summary=[
            f"Paciente: {ctx.tokens.token(patient.pk)}",
            f"Valor: {_money(amount)}",
            f"Vencimento: {due:%d/%m/%Y}",
            f"Descrição: {description}",
        ],
        payload={
            "type": "income",
            "category": "session",
            "amount": float(amount),
            "status": "pending",
            "due_date": due.isoformat(),
            "description": description,
            "patient": patient.pk,
        },
    )


MESSAGE_CATEGORIES = {
    "lembrete": "appointment_reminder",
    "confirmacao": "appointment_confirmation",
    "remarcacao": "appointment_rescheduled",
    "cancelamento": "appointment_canceled",
    "formulario": "form_reminder",
    "pagamento": "payment_due",
    "outro": "other",
}


def propor_mensagem(ctx: ToolContext, args: dict) -> str:
    patient = _patient(ctx, args.get("paciente"))
    text = str(args.get("texto") or "").strip()[:2000]
    if len(text) < 5:
        raise ToolError("Escreva o texto da mensagem.")
    channel = "email" if str(args.get("canal") or "").lower().startswith("e") else "whatsapp_manual"
    category = MESSAGE_CATEGORIES.get(fold(str(args.get("tipo") or "outro")), "other")
    payload = {
        "patient_id": patient.pk,
        "channel": channel,
        "category": category,
        "body": text,
    }
    if channel == "email":
        payload["subject"] = " ".join(str(args.get("assunto") or "Mensagem do consultório").split())[:120]
    if args.get("sessao_id"):
        appointment = _appointment(ctx, args.get("sessao_id"))
        if appointment.patient_id == patient.pk:
            payload["appointment_id"] = appointment.pk
    return _propose(
        ctx,
        kind="mensagem",
        title="Enviar mensagem" if channel == "email" else "Mensagem por WhatsApp",
        summary=[
            f"Para: {ctx.tokens.token(patient.pk)}",
            f"Canal: {'E-mail' if channel == 'email' else 'WhatsApp (você envia pelo seu celular)'}",
        ],
        payload=payload,
    )


def _pick_by_name(items: list[tuple[str, Any]], wanted: str, *, what: str) -> Any:
    """Acha um item pelo nome (sem acento, parcial). Ambíguo ou vazio devolve a lista."""

    if not items:
        raise ToolError(f"Não há {what} disponível para você.")
    names = ", ".join(f'"{name}"' for name, _ in items[:20])
    needle = fold(wanted.strip())
    if not needle:
        raise ToolError(f"Diga qual {what}. Disponíveis: {names}.")
    exact = [item for name, item in items if fold(name) == needle]
    found = exact or [item for name, item in items if needle in fold(name)]
    if len(found) == 1:
        return found[0]
    if not found:
        raise ToolError(f"Nenhum {what} com esse nome. Disponíveis: {names}.")
    raise ToolError(f"Mais de um {what} combina. Pergunte qual: {names}.")


def propor_documento(ctx: ToolContext, args: dict) -> str:
    from apps.documents.models import DocumentTemplate
    from apps.documents.selectors import owned_templates

    patient = _patient(ctx, args.get("paciente"))
    templates = owned_templates(owner=ctx.user, organization=ctx.organization).filter(
        status=DocumentTemplate.Status.ACTIVE, archived_at__isnull=True
    )
    template = _pick_by_name(
        [(item.name, item) for item in templates.order_by("name")[:MAX_ROWS]],
        str(args.get("modelo") or ""),
        what="modelo de documento",
    )
    title = " ".join(str(args.get("titulo") or "").split())[:200]
    payload: dict[str, Any] = {"template_public_id": str(template.public_id), "patient_id": patient.pk}
    if title:
        payload["title"] = title
    return _propose(
        ctx,
        kind="documento",
        title="Preparar documento",
        summary=[
            f"Paciente: {ctx.tokens.token(patient.pk)}",
            f"Modelo: {template.name}",
            "Cria um rascunho com os dados do cadastro. Você revisa o texto antes de gerar o PDF.",
        ],
        payload=payload,
    )


def propor_formulario(ctx: ToolContext, args: dict) -> str:
    from apps.forms.services import patient_forms

    patient = _patient(ctx, args.get("paciente"))
    forms = patient_forms.sendable_forms(user=ctx.user, organization=ctx.organization).order_by("name")
    templates = patient_forms.sendable_templates(user=ctx.user, organization=ctx.organization).order_by("name")
    choice = _pick_by_name(
        [(form.name, ("form", form.pk, form.name)) for form in forms[:MAX_ROWS]]
        + [(template.name, ("template", template.pk, template.name)) for template in templates[:MAX_ROWS]],
        str(args.get("formulario") or ""),
        what="formulário",
    )
    by_email = not str(args.get("canal") or "email").lower().startswith("l")
    if by_email and not (patient.email or "").strip():
        raise ToolError("Esse paciente não tem e-mail no cadastro. Proponha pelo canal link, para o terapeuta enviar.")
    kind, pk, name = choice
    return _propose(
        ctx,
        kind="formulario",
        title="Enviar formulário",
        summary=[
            f"Para: {ctx.tokens.token(patient.pk)}",
            f"Formulário: {name}",
            "Canal: e-mail para o endereço do cadastro" if by_email else "Canal: link para você copiar e enviar",
        ],
        payload={"patient_id": patient.pk, "choice": {kind: pk}, "by_email": by_email},
    )

# --- registro --------------------------------------------------------------

_PATIENT = {"type": "string", "description": "Marcador do paciente, por exemplo P3."}
_DATE = {"type": "string", "description": "Data no formato AAAA-MM-DD."}
_SESSION = {"type": "integer", "description": "Número (id) da sessão, como aparece em listar_sessoes."}

TOOLS: tuple[Tool, ...] = (
    Tool(
        "buscar_paciente",
        "Procura pacientes pelo nome (ou parte dele) e devolve o marcador [Pn], situação e próxima sessão.",
        {"type": "object", "properties": {"nome": {"type": "string"}}, "required": ["nome"]},
        buscar_paciente,
        "pacientes",
        "patients.view",
        "Procurando paciente",
    ),
    Tool(
        "listar_sessoes",
        "Lista sessões da agenda num período (padrão: hoje até 7 dias). Mostra id, data, paciente e situação.",
        {
            "type": "object",
            "properties": {
                "de": _DATE,
                "ate": _DATE,
                "paciente": _PATIENT,
                "situacao": {
                    "type": "string",
                    "enum": ["scheduled", "confirmed", "completed", "missed", "cancelled", "rescheduled"],
                },
            },
        },
        listar_sessoes,
        "agenda",
        "scheduling.view",
        "Consultando a agenda",
    ),
    Tool(
        "comparecimento",
        "Conta sessões por situação e a taxa de comparecimento num período (padrão: últimos 90 dias).",
        {"type": "object", "properties": {"de": _DATE, "ate": _DATE, "paciente": _PATIENT}},
        comparecimento,
        "agenda",
        "scheduling.view",
        "Calculando o comparecimento",
    ),
    Tool(
        "resumo_semanal",
        "Números da última semana completa (segunda a domingo) comparados com a anterior: sessões realizadas, faltas, "
        "comparecimento, recebido, pacientes novos e formulários respondidos, mais o que ainda vem na semana atual.",
        {"type": "object", "properties": {}},
        resumo_semanal,
        "agenda",
        "scheduling.view",
        "Montando o resumo da semana",
    ),
    Tool(
        "resumo_financeiro",
        "Recebido, despesas, a receber, a pagar e vencido num período (padrão: mês atual). Use várias vezes para comparar meses.",
        {"type": "object", "properties": {"de": _DATE, "ate": _DATE}},
        resumo_financeiro,
        "financeiro",
        "finances.view",
        "Somando o financeiro",
    ),
    Tool(
        "listar_cobrancas",
        "Lista cobranças de pacientes: abertas, vencidas ou pagas (pagas usa o período de/ate).",
        {
            "type": "object",
            "properties": {
                "situacao": {"type": "string", "enum": ["abertas", "vencidas", "pagas"]},
                "paciente": _PATIENT,
                "de": _DATE,
                "ate": _DATE,
            },
        },
        listar_cobrancas,
        "financeiro",
        "finances.view",
        "Consultando cobranças",
    ),
    Tool(
        "historico_paciente",
        "Resumo administrativo de um paciente: sessões, próxima sessão, valores em aberto e formulários pendentes. Nunca inclui prontuário.",
        {"type": "object", "properties": {"paciente": _PATIENT}, "required": ["paciente"]},
        historico_paciente,
        "pacientes",
        "patients.view",
        "Reunindo o histórico do paciente",
    ),
    Tool(
        "pacientes_sem_retorno",
        "Pacientes ativos sem sessão há N dias (padrão 30) e sem nada marcado.",
        {"type": "object", "properties": {"dias": {"type": "integer"}}},
        pacientes_sem_retorno,
        "pacientes",
        "patients.view",
        "Procurando quem não voltou",
    ),
    Tool(
        "ajuda_sistema",
        "Explica como usar o Elo Terapêutico (onde fica cada função, passo a passo).",
        {"type": "object", "properties": {"pergunta": {"type": "string"}}, "required": ["pergunta"]},
        ajuda_sistema,
        None,
        None,
        "Consultando o guia do sistema",
    ),
    Tool(
        "propor_agendamento",
        "Propõe marcar uma sessão. Não marca: o terapeuta confirma no cartão.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "data": _DATE,
                "hora": {"type": "string", "description": "HH:MM"},
                "duracao_minutos": {"type": "integer"},
                "modalidade": {"type": "string", "enum": ["presencial", "online"]},
            },
            "required": ["paciente", "data", "hora"],
        },
        propor_agendamento,
        "agenda",
        "scheduling.manage",
        "Preparando o agendamento",
        is_action=True,
    ),
    Tool(
        "propor_remarcacao",
        "Propõe mudar uma sessão de horário, mantendo a duração. Não remarca: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {"sessao_id": _SESSION, "data": _DATE, "hora": {"type": "string", "description": "HH:MM"}},
            "required": ["sessao_id", "data", "hora"],
        },
        propor_remarcacao,
        "agenda",
        "scheduling.manage",
        "Preparando a remarcação",
        is_action=True,
    ),
    Tool(
        "propor_cancelamento",
        "Propõe desmarcar uma sessão. Não desmarca: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {"sessao_id": _SESSION, "motivo": {"type": "string"}},
            "required": ["sessao_id"],
        },
        propor_cancelamento,
        "agenda",
        "scheduling.manage",
        "Preparando o cancelamento",
        is_action=True,
    ),
    Tool(
        "propor_cobranca",
        "Propõe criar uma cobrança (receita a receber) para um paciente. Não cria: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "valor": {"type": "number", "description": "Em reais, por exemplo 150.00. Vazio usa o valor da sessão do cadastro."},
                "vencimento": _DATE,
                "descricao": {"type": "string"},
            },
            "required": ["paciente"],
        },
        propor_cobranca,
        "financeiro",
        "finances.manage",
        "Preparando a cobrança",
        is_action=True,
    ),
    Tool(
        "propor_mensagem",
        "Propõe enviar uma mensagem a um paciente (lembrete, confirmação, cobrança...). Escreva o texto completo, "
        "acolhedor e sem informação clínica; use o marcador do paciente onde iria o nome. Não envia: o terapeuta revisa e confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "texto": {"type": "string"},
                "canal": {"type": "string", "enum": ["whatsapp", "email"]},
                "assunto": {"type": "string"},
                "tipo": {"type": "string", "enum": list(MESSAGE_CATEGORIES)},
                "sessao_id": _SESSION,
            },
            "required": ["paciente", "texto"],
        },
        propor_mensagem,
        "comunicacoes",
        "communications.manage",
        "Escrevendo a mensagem",
        is_action=True,
    ),
    Tool(
        "propor_documento",
        "Propõe preparar um documento (declaração, atestado, recibo, contrato...) a partir de um modelo da clínica. "
        "Cria só um rascunho com os dados do cadastro; o terapeuta revisa e gera o PDF. Não escreva conteúdo clínico.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "modelo": {
                    "type": "string",
                    "description": "Nome do modelo, como o terapeuta falou. Vazio devolve a lista de modelos.",
                },
                "titulo": {"type": "string"},
            },
            "required": ["paciente", "modelo"],
        },
        propor_documento,
        "documentos",
        "documents.manage",
        "Preparando o documento",
        is_action=True,
    ),
    Tool(
        "propor_formulario",
        "Propõe enviar um formulário da clínica (anamnese, escala, cadastro...) para o paciente responder. "
        "Não envia: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "formulario": {
                    "type": "string",
                    "description": "Nome do formulário. Vazio devolve a lista de formulários.",
                },
                "canal": {"type": "string", "enum": ["email", "link"]},
            },
            "required": ["paciente", "formulario"],
        },
        propor_formulario,
        "formularios",
        "forms.manage",
        "Preparando o formulário",
        is_action=True,
    ),
)

TOOLS_BY_NAME = {tool.name: tool for tool in TOOLS}


def tools_for(ctx: ToolContext) -> list[Tool]:
    """Só o que a pessoa pode usar e deixou a Lia consultar."""

    allowed_sources = {item["key"] for item in available_sources(ctx.membership)} & ctx.sources
    return [
        tool
        for tool in TOOLS
        if (tool.source is None or tool.source in allowed_sources)
        and (tool.capability is None or ctx.can(tool.capability))
    ]


def run_tool(ctx: ToolContext, name: str, args: dict, allowed: list[Tool]) -> str:
    tool = next((item for item in allowed if item.name == name), None)
    if tool is None:
        return "Ferramenta indisponível para esta pessoa ou desligada. Responda sem ela."
    if ctx.organization is None and tool.source is not None:
        return "Sem clínica ativa: não há dados para consultar."
    try:
        return tool.run(ctx, args)
    except ToolError as exc:
        return f"Não foi possível: {exc}"
