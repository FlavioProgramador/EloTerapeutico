"""Resumo do dia e alertas, sem IA.

Calculado direto no banco, com o mesmo recorte das telas, e mostrado só para
quem pediu: nada daqui vai para o provedor de IA. Cada alerta traz um atalho
para a tela e uma pergunta pronta para a Lia continuar.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.organizations.permissions.capabilities import has_capability

from .context import WEEKDAYS, _money
from .tools import ToolContext, _appointments, _patients, _transactions

RETURN_DAYS = 30


def _plural(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def build_briefing(*, user, organization, membership) -> dict:
    now = timezone.localtime()
    result: dict = {
        "date": f"{WEEKDAYS[now.weekday()]} {now:%d/%m}",
        "today": [],
        "alerts": [],
    }
    if organization is None or membership is None:
        return result

    from apps.patients.models import Patient
    from apps.patients.selectors.patients import patients_accessible_to
    from apps.scheduling.models import Appointment

    ctx = ToolContext(user=user, organization=organization, membership=membership, tokens=None, sources=set())  # type: ignore[arg-type]
    alerts = result["alerts"]
    can = lambda capability: has_capability(membership, capability)  # noqa: E731

    if can("scheduling.view"):
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        appointments = _appointments(ctx).select_related("patient")
        today = appointments.filter(start_time__gte=start, start_time__lt=start + timedelta(days=1)).exclude(
            status__in=[Appointment.Status.CANCELLED, Appointment.Status.RESCHEDULED]
        )
        result["today"] = [
            {
                "id": item.pk,
                "time": f"{timezone.localtime(item.start_time):%H:%M}",
                "patient": item.patient.display_name if item.patient_id else "",
                "status": item.get_status_display(),
                "modality": item.get_modality_display(),
                "past": item.end_time < now,
            }
            for item in today.order_by("start_time")[:20]
        ]
        unconfirmed = appointments.filter(
            status=Appointment.Status.SCHEDULED, start_time__gte=now, start_time__lt=now + timedelta(hours=48)
        ).count()
        if unconfirmed:
            alerts.append(
                {
                    "key": "unconfirmed",
                    "tone": "warning",
                    "title": f"{_plural(unconfirmed, 'sessão', 'sessões')} sem confirmação nas próximas 48h",
                    "href": "/dashboard/agenda",
                    "prompt": "Prepare mensagens de confirmação para as sessões das próximas 48 horas que ainda não foram confirmadas.",
                }
            )
        pending_close = appointments.filter(
            status__in=[Appointment.Status.SCHEDULED, Appointment.Status.CONFIRMED],
            end_time__lt=now,
            start_time__gte=now - timedelta(days=7),
        ).count()
        if pending_close:
            alerts.append(
                {
                    "key": "unclosed",
                    "tone": "info",
                    "title": f"{_plural(pending_close, 'sessão passada', 'sessões passadas')} sem registro de realizada ou falta",
                    "href": "/dashboard/agenda",
                    "prompt": "Quais sessões dos últimos 7 dias ainda não foram marcadas como realizadas ou falta?",
                }
            )

    if can("finances.view"):
        from apps.finances.models import FinancialTransaction

        overdue = _transactions(ctx).filter(
            transaction_type=FinancialTransaction.TransactionType.INCOME,
            payment_status__in=[FinancialTransaction.PaymentStatus.PENDING, FinancialTransaction.PaymentStatus.PARTIAL],
            due_date__lt=now.date(),
        )
        count = overdue.count()
        if count:
            total = sum(((row.amount or 0) - (row.paid_amount or 0) for row in overdue[:500]), Decimal("0"))
            alerts.append(
                {
                    "key": "overdue",
                    "tone": "danger",
                    "title": f"{_plural(count, 'cobrança vencida', 'cobranças vencidas')}, {_money(total)} no total",
                    "href": "/dashboard/financeiro",
                    "prompt": "Quem está com pagamento vencido? Prepare uma mensagem gentil de cobrança para cada um.",
                }
            )

    if can("forms.view"):
        from apps.forms.models import FormSubmission
        from apps.forms.selectors.submissions import submissions_for_user

        to_review = submissions_for_user(user=user, organization=organization).filter(
            status=FormSubmission.Status.SUBMITTED
        ).count()
        if to_review:
            alerts.append(
                {
                    "key": "forms",
                    "tone": "info",
                    "title": f"{_plural(to_review, 'formulário respondido', 'formulários respondidos')} aguardando sua revisão",
                    "href": "/dashboard/formularios",
                    "prompt": None,
                }
            )

    if can("patients.view") and can("scheduling.view"):
        since = now - timedelta(days=RETURN_DAYS)
        recent = _appointments(ctx).filter(start_time__gte=since).values_list("patient_id", flat=True)
        absent = _patients(ctx).filter(status=Patient.Status.ACTIVE).exclude(pk__in=recent).count()
        if absent:
            alerts.append(
                {
                    "key": "absent",
                    "tone": "info",
                    "title": f"{_plural(absent, 'paciente ativo', 'pacientes ativos')} sem sessão há mais de {RETURN_DAYS} dias",
                    "href": "/dashboard/patients",
                    "prompt": f"Quais pacientes ativos estão sem sessão há mais de {RETURN_DAYS} dias? Sugira uma mensagem de retomada.",
                }
            )

    if can("patients.view"):
        birthdays = list(
            patients_accessible_to(user, organization=organization, membership=membership)
            .filter(status=Patient.Status.ACTIVE, birth_date__month=now.month, birth_date__day=now.day)
            [:5]
        )
        if birthdays:
            names = ", ".join(patient.display_name for patient in birthdays)
            alerts.append(
                {
                    "key": "birthdays",
                    "tone": "success",
                    "title": f"Aniversário hoje: {names}",
                    "href": "/dashboard/patients",
                    "prompt": "Escreva uma mensagem curta de feliz aniversário para um paciente, sem informação clínica.",
                }
            )

    if can("communications.view"):
        from apps.communications.models import Communication
        from apps.communications.selectors.communications import communications_for_user

        failed = communications_for_user(user, organization=organization).filter(
            status=Communication.Status.FAILED, created_at__gte=now - timedelta(days=7)
        ).count()
        if failed:
            alerts.append(
                {
                    "key": "failed_messages",
                    "tone": "danger",
                    "title": f"{_plural(failed, 'mensagem falhou', 'mensagens falharam')} no envio nesta semana",
                    "href": "/dashboard/comunicacoes",
                    "prompt": None,
                }
            )

    return result
