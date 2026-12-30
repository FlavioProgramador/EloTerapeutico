"""Sugestões do dia, sem IA: o que vale fazer agora, por que e onde.

Cada regra olha o banco com o mesmo recorte da tela correspondente e devolve no
máximo uma sugestão. A ordem da lista é a prioridade. ``prompt`` é a pergunta
pronta para a Lia continuar; sem ela, a sugestão só leva à tela. ``screen`` é a
tela em que a sugestão também aparece ao lado do mascote.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
from decimal import Decimal

from django.db.models import Count, Sum

from .context import _money
from .tools import ToolContext, _appointments, _patients, _transactions

RETURN_DAYS = 30
Rule = Callable[[ToolContext, datetime], dict | None]


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def _suggestion(key: str, tone: str, screen: str, href: str, *, title: str, reason: str, prompt=None, action: str) -> dict:
    return {
        "key": key,
        "tone": tone,
        "screen": screen,
        "href": href,
        "title": title,
        "reason": reason,
        "prompt": prompt,
        "action": action,
    }


def unconfirmed(ctx: ToolContext, now: datetime) -> dict | None:
    from apps.scheduling.models import Appointment

    if not ctx.can("scheduling.view"):
        return None
    count = (
        _appointments(ctx)
        .filter(status=Appointment.Status.SCHEDULED, start_time__gte=now, start_time__lt=now + timedelta(hours=48))
        .count()
    )
    if not count:
        return None
    return _suggestion(
        "unconfirmed",
        "warning",
        "agenda",
        "/dashboard/agenda",
        title=f"{_plural(count, 'sessão', 'sessões')} sem confirmação nas próximas 48h",
        reason="Um lembrete agora ainda dá tempo de remarcar se a pessoa não puder vir.",
        prompt="Prepare mensagens de confirmação para as sessões das próximas 48 horas que ainda não foram confirmadas.",
        action="Preparar mensagens",
    )


def unclosed(ctx: ToolContext, now: datetime) -> dict | None:
    from apps.scheduling.selectors.appointments import appointments_awaiting_outcome

    if not ctx.can("scheduling.view"):
        return None
    count = appointments_awaiting_outcome(_appointments(ctx), now=now).count()
    if not count:
        return None
    return _suggestion(
        "unclosed",
        "info",
        "agenda",
        "/dashboard/agenda",
        title=f"{_plural(count, 'sessão passada', 'sessões passadas')} sem registro de realizada ou falta",
        reason="Sem esse registro, elas ficam fora do comparecimento e dos relatórios.",
        prompt="Prepare o registro das sessões passadas que ainda não têm realizada nem falta, para eu marcar como foi cada uma.",
        action="Registrar agora",
    )


def unbilled(ctx: ToolContext, now: datetime) -> dict | None:
    if not ctx.can("finances.view"):
        return None
    from .tools.finance_routine import recent_unbilled

    found = recent_unbilled(ctx, now).aggregate(count=Count("pk"), total=Sum("session_value"))
    count = found["count"]
    if not count:
        return None
    manage = ctx.can("finances.manage")
    return _suggestion(
        "unbilled",
        "warning",
        "financeiro",
        "/dashboard/financeiro",
        title=f"{_plural(count, 'sessão realizada', 'sessões realizadas')} sem cobrança, {_money(found['total'] or 0)} no total",
        reason="Esse valor ainda não aparece no seu financeiro.",
        prompt="Prepare as cobranças das sessões realizadas que ainda estão sem cobrança." if manage else None,
        action="Gerar cobranças" if manage else "Ver financeiro",
    )


def overdue(ctx: ToolContext, now: datetime) -> dict | None:
    from apps.finances.models import FinancialTransaction

    if not ctx.can("finances.view"):
        return None
    rows = _transactions(ctx).filter(
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        payment_status__in=[FinancialTransaction.PaymentStatus.PENDING, FinancialTransaction.PaymentStatus.PARTIAL],
        due_date__lt=now.date(),
    )
    count = rows.count()
    if not count:
        return None
    total = sum(((row.amount or 0) - (row.paid_amount or 0) for row in rows[:500]), Decimal("0"))
    return _suggestion(
        "overdue",
        "danger",
        "financeiro",
        "/dashboard/financeiro",
        title=f"{_plural(count, 'cobrança vencida', 'cobranças vencidas')}, {_money(total)} no total",
        reason="A Lia escreve um lembrete gentil para cada pessoa, e você revisa antes de enviar.",
        prompt="Quem está com pagamento vencido? Prepare uma mensagem gentil de cobrança para cada um.",
        action="Preparar lembretes",
    )


def failed_messages(ctx: ToolContext, now: datetime) -> dict | None:
    if not ctx.can("communications.view"):
        return None
    from apps.communications.models import Communication
    from apps.communications.selectors.communications import communications_for_user

    count = (
        communications_for_user(ctx.user, organization=ctx.organization)
        .filter(status=Communication.Status.FAILED, created_at__gte=now - timedelta(days=7))
        .count()
    )
    if not count:
        return None
    return _suggestion(
        "failed_messages",
        "danger",
        "comunicacoes",
        "/dashboard/comunicacoes?aba=historico&status=failed",
        title=f"{_plural(count, 'mensagem falhou', 'mensagens falharam')} no envio nesta semana",
        reason="Quem deveria receber ainda não foi avisado.",
        action="Ver mensagens",
    )


def forms_to_review(ctx: ToolContext, now: datetime) -> dict | None:
    if not ctx.can("forms.view"):
        return None
    from apps.forms.models import FormSubmission
    from apps.forms.selectors.submissions import submissions_for_user

    count = (
        submissions_for_user(user=ctx.user, organization=ctx.organization)
        .filter(status=FormSubmission.Status.SUBMITTED)
        .count()
    )
    if not count:
        return None
    return _suggestion(
        "forms",
        "info",
        "formularios",
        "/dashboard/formularios",
        title=f"{_plural(count, 'formulário respondido', 'formulários respondidos')} aguardando sua revisão",
        reason="Vale ler antes da próxima sessão com a pessoa.",
        action="Revisar respostas",
    )


def birthdays(ctx: ToolContext, now: datetime) -> dict | None:
    from apps.patients.models import Patient

    if not ctx.can("patients.view"):
        return None
    people = list(
        _patients(ctx).filter(status=Patient.Status.ACTIVE, birth_date__month=now.month, birth_date__day=now.day)[:5]
    )
    if not people:
        return None
    return _suggestion(
        "birthdays",
        "success",
        "pacientes",
        "/dashboard/patients",
        title=f"Aniversário hoje: {', '.join(patient.display_name for patient in people)}",
        reason="Uma mensagem curta ajuda a manter o vínculo.",
        prompt="Escreva uma mensagem curta de feliz aniversário para um paciente, sem informação clínica.",
        action="Escrever mensagem",
    )


def absent(ctx: ToolContext, now: datetime) -> dict | None:
    from apps.patients.models import Patient

    if not (ctx.can("patients.view") and ctx.can("scheduling.view")):
        return None
    recent = _appointments(ctx).filter(start_time__gte=now - timedelta(days=RETURN_DAYS)).values_list("patient_id", flat=True)
    count = _patients(ctx).filter(status=Patient.Status.ACTIVE).exclude(pk__in=recent).count()
    if not count:
        return None
    return _suggestion(
        "absent",
        "info",
        "pacientes",
        "/dashboard/patients",
        title=f"{_plural(count, 'paciente ativo', 'pacientes ativos')} sem sessão há mais de {RETURN_DAYS} dias",
        reason="Um contato agora facilita a retomada, ou mostra que é hora de encerrar o cadastro.",
        prompt=f"Quais pacientes ativos estão sem sessão há mais de {RETURN_DAYS} dias? Sugira uma mensagem de retomada.",
        action="Retomar contato",
    )


def waitlist(ctx: ToolContext, now: datetime) -> dict | None:
    if not ctx.can("scheduling.manage"):
        return None
    from apps.scheduling.models import WaitlistEntry
    from apps.scheduling.services.waitlist import entries_visible_to

    count = (
        entries_visible_to(organization=ctx.organization, membership=ctx.membership, user=ctx.user)
        .filter(status=WaitlistEntry.Status.WAITING)
        .count()
    )
    if not count:
        return None
    return _suggestion(
        "waitlist",
        "info",
        "agenda",
        "/dashboard/agenda",
        title=f"{_plural(count, 'pessoa', 'pessoas')} na lista de espera",
        reason="A Lia cruza as preferências de cada uma com os horários livres.",
        prompt="Quais horários livres dos próximos 14 dias combinam com quem está na lista de espera?",
        action="Achar horários",
    )


def no_reminders(ctx: ToolContext, now: datetime) -> dict | None:
    if not (ctx.can("communications.manage") and ctx.can("scheduling.view")):
        return None
    from apps.communications.models import CommunicationAutomation
    from apps.communications.services.scheduled_operations import APPOINTMENT_REMINDER_EVENT

    # Automação de cobrança ou de formulário não avisa ninguém da sessão.
    if CommunicationAutomation.objects.filter(
        organization=ctx.organization, is_active=True, event_type=APPOINTMENT_REMINDER_EVENT
    ).exists():
        return None
    if not _appointments(ctx).filter(start_time__gte=now).exists():
        return None
    return _suggestion(
        "no_reminders",
        "info",
        "comunicacoes",
        "/dashboard/comunicacoes?aba=automacoes",
        title="Nenhum lembrete automático de sessão ligado",
        reason="Com um ligado, o Elo avisa os pacientes antes da sessão sem você lembrar disso.",
        action="Ver automações",
    )


def no_email(ctx: ToolContext, now: datetime) -> dict | None:
    from apps.patients.models import Patient

    if not ctx.can("patients.update"):
        return None
    count = _patients(ctx).filter(status=Patient.Status.ACTIVE, email="", guardian_email="").count()
    if not count:
        return None
    return _suggestion(
        "no_email",
        "info",
        "pacientes",
        "/dashboard/patients",
        title=f"{_plural(count, 'paciente ativo', 'pacientes ativos')} sem e-mail no cadastro",
        reason="Sem e-mail, lembretes, formulários e documentos não chegam pelo Elo.",
        action="Completar cadastros",
    )


# Do que vence primeiro ao que melhora a rotina.
RULES: tuple[Rule, ...] = (
    unconfirmed,
    unclosed,
    unbilled,
    overdue,
    failed_messages,
    forms_to_review,
    birthdays,
    absent,
    waitlist,
    no_reminders,
    no_email,
)


def build_suggestions(ctx: ToolContext, now: datetime) -> list[dict]:
    return [item for item in (rule(ctx, now) for rule in RULES) if item]
