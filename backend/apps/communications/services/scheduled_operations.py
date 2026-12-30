"""Geração idempotente de comunicações operacionais recorrentes.

Roda periodicamente (Celery beat, ``schedule_communication_automations`` ou
``process_communications --automations-every``). Cada evento tem uma
``event_version`` que define quantas vezes a mesma mensagem pode sair:

- pagamento perto do vencimento: uma vez por data de vencimento;
- pagamento vencido: uma vez por semana, até ``overdue_max_days``;
- formulário e assinatura pendentes: a cada ``reminder_interval_days``, no
  máximo ``max_reminders`` vezes;
- pacote no fim: uma vez para cada saldo (2 e depois 1 sessão);
- lembrete de sessão: uma vez por horário de sessão (cobre sessões marcadas
  antes de a automação ser ativada).
"""

from __future__ import annotations

from calendar import isleap
from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.db.models import Max, Q
from django.utils import timezone

from apps.communications.models import (
    CommunicationAutomation,
    CommunicationRecipient,
    PublicCommunicationActionToken,
)
from apps.communications.services.automations import (
    emit_domain_event,
    has_pending_automation_runs,
)
from apps.communications.services.public_actions import (
    issue_appointment_action_links,
    issue_document_access_link,
    issue_form_access_link,
)
from apps.communications.services.whatsapp import BIRTHDAY_EVENT
from apps.documents.models import DocumentSignatureRequest, GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.finances.selectors import transactions_requiring_reminder
from apps.forms.models import FormSubmission
from apps.organizations.models import Organization
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, PatientPackage

APPOINTMENT_REMINDER_EVENT = "appointment.reminder_due"
APPOINTMENT_REMINDER_STATUSES = (
    Appointment.Status.SCHEDULED,
    Appointment.Status.CONFIRMED,
)


def _reminder_round(created_at, now, *, first_after_hours: int, interval_days: int):
    """Número da rodada de lembrete (0, 1, 2...) ou ``None`` antes da primeira."""

    elapsed = now - created_at - timedelta(hours=max(first_after_hours, 1))
    if elapsed < timedelta(0):
        return None
    return int(elapsed // timedelta(days=max(interval_days, 1)))


def _schedule_finance(*, today, due_days: int, overdue_max_days: int) -> int:
    # Uma clínica pode pedir mais antecedência; cada automação confere a própria antes de enviar.
    longest = (
        CommunicationAutomation.objects.filter(
            event_type="financial.payment_due_soon", is_active=True, send_before_event=True
        ).aggregate(longest=Max("delay_value"))["longest"]
        or 0
    )
    due_limit = today + timedelta(days=max(due_days, longest, 0))
    oldest_due = today - timedelta(days=max(overdue_max_days, 1))
    created_total = 0
    transactions = transactions_requiring_reminder(
        today=today,
        due_limit=due_limit,
    ).filter(due_date__gte=oldest_due)
    for financial_transaction in transactions.iterator(chunk_size=200):
        due_date = financial_transaction.due_date
        if due_date < today:
            event_type = "financial.payment_overdue"
            week = (today - due_date).days // 7
            event_version = f"{due_date.isoformat()}:week-{week}"
        else:
            event_type = "financial.payment_due_soon"
            event_version = due_date.isoformat()
        created = emit_domain_event(
            owner=financial_transaction.therapist,
            event_type=event_type,
            organization=financial_transaction.organization,
            patient=financial_transaction.patient,
            financial_transaction=financial_transaction,
            source_object_type=FinancialTransaction._meta.label,
            source_object_id=str(financial_transaction.pk),
            variables={
                "payment_amount": f"R$ {financial_transaction.outstanding_amount:.2f}",
                "payment_due_date": due_date.strftime("%d/%m/%Y"),
                "payment_status": financial_transaction.get_payment_status_display(),
            },
            event_version=event_version,
        )
        created_total += len(created)
    return created_total


def _schedule_forms(*, now, first_after_hours, interval_days, max_reminders) -> int:
    created_total = 0
    submissions = FormSubmission.objects.filter(
        status=FormSubmission.Status.DRAFT,
        patient__isnull=False,
        created_at__lte=now - timedelta(hours=max(first_after_hours, 1)),
    ).select_related("owner", "patient", "form", "organization")
    for submission in submissions.iterator(chunk_size=200):
        reminder = _reminder_round(
            submission.created_at,
            now,
            first_after_hours=first_after_hours,
            interval_days=interval_days,
        )
        if reminder is None or reminder >= max_reminders:
            continue
        version = f"reminder-{reminder}"
        if not has_pending_automation_runs(
            owner=submission.owner,
            event_type="form.due_soon",
            organization=submission.organization,
            source_object_id=str(submission.pk),
            event_version=version,
        ):
            continue
        PublicCommunicationActionToken.objects.filter(
            owner=submission.owner,
            form_submission=submission,
            purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS,
            used_at__isnull=True,
            revoked_at__isnull=True,
            expires_at__gt=now,
        ).update(revoked_at=now)
        form_link = issue_form_access_link(
            submission.owner,
            submission.patient,
            submission,
        )
        created = emit_domain_event(
            owner=submission.owner,
            event_type="form.due_soon",
            organization=submission.organization,
            patient=submission.patient,
            form_submission=submission,
            source_object_type="forms.FormSubmission",
            source_object_id=str(submission.pk),
            variables={"form_name": submission.form.name, "form_link": form_link},
            event_version=version,
        )
        created_total += len(created)
    return created_total


def _schedule_packages() -> int:
    created_total = 0
    packages = PatientPackage.objects.filter(
        status=PatientPackage.Status.ACTIVE,
        sessions_contracted__gt=0,
    ).select_related("therapist", "patient", "organization")
    for package in packages.iterator(chunk_size=200):
        remaining = package.remaining_sessions
        if remaining <= 0 or remaining > 2:
            continue
        created = emit_domain_event(
            owner=package.therapist,
            event_type="financial.package_ending",
            organization=package.organization,
            patient=package.patient,
            source_object_type="agenda.PatientPackage",
            source_object_id=str(package.pk),
            variables={"package_remaining_sessions": remaining},
            event_version=f"remaining-{remaining}",
        )
        created_total += len(created)
    return created_total


def _schedule_documents(*, now, first_after_hours, interval_days, max_reminders) -> int:
    """Lembra quem precisa assinar: o paciente ou o responsável legal."""

    from apps.documents.services.signatures import signature_url

    created_total = 0
    requests = DocumentSignatureRequest.objects.filter(
        status=DocumentSignatureRequest.Status.PENDING,
        expires_at__gt=now,
        document__status=GeneratedDocument.Status.COMPLETED,
        created_at__lte=now - timedelta(hours=max(first_after_hours, 1)),
    ).select_related("document", "document__owner", "document__patient", "document__organization")
    for request in requests.iterator(chunk_size=200):
        document = request.document
        guardian = request.signer_role == DocumentSignatureRequest.SignerRole.GUARDIAN
        reminder = _reminder_round(
            request.created_at,
            now,
            first_after_hours=first_after_hours,
            interval_days=interval_days,
        )
        if reminder is None or reminder >= max_reminders:
            continue
        version = f"request-{request.pk}-reminder-{reminder}"
        if not has_pending_automation_runs(
            owner=document.owner,
            event_type="document.signature_requested",
            organization=document.organization,
            source_object_id=str(document.pk),
            event_version=version,
        ):
            continue
        created = emit_domain_event(
            owner=document.owner,
            event_type="document.signature_requested",
            organization=document.organization,
            patient=document.patient,
            document=document,
            source_object_type="documents.GeneratedDocument",
            source_object_id=str(document.pk),
            variables={
                "document_name": document.title,
                "document_link": signature_url(request),
                # O modelo cumprimenta pelo nome: é o de quem recebe, não o do paciente menor.
                **({"patient_name": request.signer_name} if guardian else {}),
            },
            event_version=version,
            recipient_type=CommunicationRecipient.RecipientType.GUARDIAN if guardian else None,
        )
        created_total += len(created)
    return created_total


def _schedule_appointment_reminders(*, now, horizon_days: int) -> int:
    """Agenda lembretes de sessões marcadas antes de a automação existir.

    O sinal da agenda já agenda o lembrete quando a sessão é criada ou
    remarcada; aqui só entram as sessões que ficaram sem lembrete. A versão
    do evento é o horário da sessão, então nada sai duplicado.
    """

    organization_ids = set(
        CommunicationAutomation.objects.filter(
            event_type=APPOINTMENT_REMINDER_EVENT,
            is_active=True,
        ).values_list("organization_id", flat=True)
    )
    if not organization_ids:
        return 0
    created_total = 0
    appointments = Appointment.objects.filter(
        organization_id__in=organization_ids,
        status__in=APPOINTMENT_REMINDER_STATUSES,
        start_time__gt=now,
        start_time__lte=now + timedelta(days=max(horizon_days, 1)),
        patient__isnull=False,
    ).select_related("therapist", "patient", "organization")
    for appointment in appointments.iterator(chunk_size=200):
        version = appointment.start_time.isoformat()
        if not has_pending_automation_runs(
            owner=appointment.therapist,
            event_type=APPOINTMENT_REMINDER_EVENT,
            organization=appointment.organization,
            source_object_id=str(appointment.pk),
            event_version=version,
        ):
            continue
        links = issue_appointment_action_links(
            appointment.therapist,
            appointment.patient,
            appointment,
        )
        created = emit_domain_event(
            owner=appointment.therapist,
            event_type=APPOINTMENT_REMINDER_EVENT,
            organization=appointment.organization,
            patient=appointment.patient,
            appointment=appointment,
            source_object_type="agenda.Appointment",
            source_object_id=str(appointment.pk),
            variables=links,
            event_version=version,
        )
        created_total += len(created)
    return created_total


BIRTHDAY_HOUR = 9


def _organization_zone(organization) -> ZoneInfo:
    try:
        return ZoneInfo(organization.timezone)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("America/Sao_Paulo")


def _schedule_birthdays(*, now) -> int:
    """Parabéns a partir das 9h da clínica, uma vez por ano. 29/02 comemora em 28/02 fora de ano bissexto."""

    organization_ids = CommunicationAutomation.objects.filter(
        event_type=BIRTHDAY_EVENT, is_active=True
    ).values("organization_id")
    created_total = 0
    for organization in Organization.objects.filter(
        pk__in=organization_ids, status=Organization.Status.ACTIVE
    ):
        local = now.astimezone(_organization_zone(organization))
        # À noite não se manda: rotina parada o dia todo perde a data, em vez de acordar alguém.
        if not BIRTHDAY_HOUR <= local.hour < 20:
            continue
        today = local.date()
        birthday = Q(birth_date__month=today.month, birth_date__day=today.day)
        if (today.month, today.day) == (2, 28) and not isleap(today.year):
            birthday |= Q(birth_date__month=2, birth_date__day=29)
        patients = Patient.objects.filter(
            birthday, organization=organization, status=Patient.Status.ACTIVE, is_active=True
        ).select_related("therapist", "organization")
        for patient in patients.iterator(chunk_size=200):
            created = emit_domain_event(
                owner=patient.therapist,
                event_type=BIRTHDAY_EVENT,
                organization=organization,
                patient=patient,
                source_object_type=Patient._meta.label,
                source_object_id=str(patient.pk),
                event_version=str(today.year),
            )
            created_total += len(created)
    return created_total


def schedule_operational_automations(
    *,
    due_days: int = 3,
    form_reminder_hours: int = 24,
    document_reminder_hours: int = 24,
    reminder_interval_days: int = 3,
    max_reminders: int = 3,
    overdue_max_days: int = 28,
    appointment_horizon_days: int = 8,
) -> dict[str, int]:
    today = timezone.localdate()
    now = timezone.now()
    return {
        "finance": _schedule_finance(
            today=today,
            due_days=due_days,
            overdue_max_days=overdue_max_days,
        ),
        "forms": _schedule_forms(
            now=now,
            first_after_hours=form_reminder_hours,
            interval_days=reminder_interval_days,
            max_reminders=max_reminders,
        ),
        "documents": _schedule_documents(
            now=now,
            first_after_hours=document_reminder_hours,
            interval_days=reminder_interval_days,
            max_reminders=max_reminders,
        ),
        "packages": _schedule_packages(),
        "birthdays": _schedule_birthdays(now=now),
        "appointments": _schedule_appointment_reminders(
            now=now,
            horizon_days=appointment_horizon_days,
        ),
    }
