"""Fluxo completo de cada automação sugerida: gatilho → fila → envio.

Os envios usam o backend de e-mail em memória do Django (nenhuma mensagem sai
da máquina). Todos os dados são fictícios.
"""

from __future__ import annotations

from datetime import datetime, time, timedelta
from decimal import Decimal
from io import StringIO
from zoneinfo import ZoneInfo

import pytest
from django.core import mail
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from apps.documents.models import DocumentSignatureRequest, GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.forms.models import FormSubmission, TherapeuticForm
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, PatientPackage
from apps.users.models import User

from ..models import (
    Communication,
    CommunicationAutomation,
    CommunicationAutomationRun,
    CommunicationChannelConfig,
    CommunicationTemplate,
    PublicCommunicationActionToken,
)
from ..services import (
    ensure_default_automations,
    ensure_default_channels,
    process_due_communications,
)
from ..services.channels import validate_channel_configuration
from ..services.scheduled_operations import schedule_operational_automations

pytestmark = pytest.mark.django_db
LOCAL_TZ = ZoneInfo("America/Sao_Paulo")


def _make_clinic(slug: str = "automacoes", name: str = "Terapeuta Automações") -> dict:
    therapist = User.objects.create_user(
        email=f"{slug}.terapeuta@example.test",
        password="SenhaForte123!",
        full_name=name,
        role=User.Role.THERAPIST,
        phone="21999990000",
        onboarding_completed_at=timezone.now(),
    )
    organization = Organization.objects.create(
        name=f"Consultório Fictício {slug}",
        slug=f"consultorio-{slug}",
        organization_type=Organization.Type.INDIVIDUAL,
        status=Organization.Status.ACTIVE,
        created_by=therapist,
    )
    OrganizationMembership.objects.create(
        organization=organization,
        user=therapist,
        role=OrganizationMembership.Role.THERAPIST,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    patient = Patient.objects.create(
        organization=organization,
        therapist=therapist,
        full_name=f"Paciente Fictício {slug.title()}",
        email=f"paciente.{slug}@example.test",
        phone="21988880000",
        whatsapp="21988880000",
        status=Patient.Status.ACTIVE,
        is_active=True,
        consent_terms_accepted=True,
        consent_at=timezone.now(),
    )
    ensure_default_channels(therapist, organization=organization)
    ensure_default_automations(therapist, organization=organization)
    return {"therapist": therapist, "organization": organization, "patient": patient}


@pytest.fixture
def clinic(db):
    return _make_clinic()


def _activate(clinic, *event_types: str) -> None:
    CommunicationAutomation.objects.filter(
        organization=clinic["organization"],
        event_type__in=event_types,
    ).update(is_active=True)


def _appointment(clinic, start, **extra) -> Appointment:
    return Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
        **extra,
    )


def _communications(clinic, event_type: str):
    return Communication.objects.filter(
        organization=clinic["organization"],
        source_event=event_type,
    )


def _send_all_due() -> dict[str, int]:
    Communication.objects.filter(status=Communication.Status.SCHEDULED).update(
        scheduled_at=timezone.now() - timedelta(seconds=1)
    )
    return process_due_communications()


def _future(days: int = 3, hour: int = 14) -> datetime:
    day = timezone.localdate() + timedelta(days=days)
    return datetime.combine(day, time(hour, 0), tzinfo=LOCAL_TZ)


# Agenda ----------------------------------------------------------------------


def test_appointment_created_sends_confirmation_email(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "appointment.created")
    with django_capture_on_commit_callbacks(execute=True):
        _appointment(clinic, _future())

    communication = _communications(clinic, "appointment.created").get()
    assert communication.status == Communication.Status.QUEUED
    assert "/comunicacoes/acao/" in communication.body

    result = process_due_communications()
    assert result["processed"] == 1
    communication.refresh_from_db()
    assert communication.status == Communication.Status.SENT
    assert mail.outbox[-1].to == ["paciente.automacoes@example.test"]


def test_reminders_24h_and_2h_are_scheduled_and_sent(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "appointment.reminder_due")
    start = _future(days=7)
    with django_capture_on_commit_callbacks(execute=True):
        appointment = _appointment(clinic, start)

    reminders = _communications(clinic, "appointment.reminder_due").order_by("scheduled_at")
    assert reminders.count() == 2
    assert [item.scheduled_at for item in reminders] == [
        start - timedelta(hours=24),
        start - timedelta(hours=2),
    ]
    # O lembrete de 2 horas usava {{meeting_link}} sem valor e falhava sempre.
    two_hours = reminders.last()
    assert "Atendimento presencial" in two_hours.body or "sala online" in two_hours.body
    assert not CommunicationAutomationRun.objects.filter(status=CommunicationAutomationRun.Status.FAILED).exists()
    # O link de confirmação do lembrete ainda vale no dia da sessão.
    token = PublicCommunicationActionToken.objects.filter(appointment=appointment).first()
    assert token.expires_at >= start - timedelta(hours=1)

    result = _send_all_due()
    assert result["processed"] == 2
    assert len(mail.outbox) == 2


def test_reschedule_cancels_old_reminders_and_notifies(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "appointment.reminder_due", "appointment.rescheduled")
    with django_capture_on_commit_callbacks(execute=True):
        appointment = _appointment(clinic, _future(days=5))
    old_ids = set(_communications(clinic, "appointment.reminder_due").values_list("id", flat=True))

    new_start = _future(days=6)
    with django_capture_on_commit_callbacks(execute=True):
        appointment.start_time = new_start
        appointment.end_time = new_start + timedelta(minutes=50)
        appointment.save()

    assert set(Communication.objects.filter(id__in=old_ids).values_list("status", flat=True)) == {
        Communication.Status.CANCELED
    }
    fresh = _communications(clinic, "appointment.reminder_due").exclude(id__in=old_ids)
    assert fresh.count() == 2
    assert _communications(clinic, "appointment.rescheduled").count() == 1


def test_cancel_sends_notice_and_cancels_pending(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "appointment.reminder_due", "appointment.canceled")
    with django_capture_on_commit_callbacks(execute=True):
        appointment = _appointment(clinic, _future(days=4))
    with django_capture_on_commit_callbacks(execute=True):
        appointment.status = Appointment.Status.CANCELLED
        appointment.save()

    assert (
        not _communications(clinic, "appointment.reminder_due").exclude(status=Communication.Status.CANCELED).exists()
    )
    notice = _communications(clinic, "appointment.canceled").get()
    assert notice.status == Communication.Status.QUEUED


def test_completed_session_cancels_pending_reminders(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "appointment.reminder_due")
    with django_capture_on_commit_callbacks(execute=True):
        appointment = _appointment(clinic, _future(days=4))
    with django_capture_on_commit_callbacks(execute=True):
        appointment.status = Appointment.Status.MISSED
        appointment.save()
    assert set(_communications(clinic, "appointment.reminder_due").values_list("status", flat=True)) == {
        Communication.Status.CANCELED
    }


def test_scheduler_backfills_reminders_once(clinic, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        _appointment(clinic, _future(days=3))
    assert not _communications(clinic, "appointment.reminder_due").exists()

    _activate(clinic, "appointment.reminder_due")
    first = schedule_operational_automations()
    tokens_after_first = PublicCommunicationActionToken.objects.count()
    second = schedule_operational_automations()

    assert first["appointments"] == 2
    assert second["appointments"] == 0
    assert PublicCommunicationActionToken.objects.count() == tokens_after_first


def test_reminder_pushed_past_session_by_window_is_skipped(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "appointment.reminder_due")
    CommunicationAutomation.objects.filter(name="Lembrete 2 horas antes").update(allowed_end_time=time(7, 0))
    with django_capture_on_commit_callbacks(execute=True):
        _appointment(clinic, _future(days=2, hour=10))
    run = CommunicationAutomationRun.objects.get(automation__name="Lembrete 2 horas antes")
    assert run.status == CommunicationAutomationRun.Status.SKIPPED
    assert run.skip_reason == "outside_delivery_window"


def test_automation_of_another_member_fires_for_clinic(clinic, django_capture_on_commit_callbacks):
    admin = User.objects.create_user(
        email="automacoes.admin@example.test",
        password="SenhaForte123!",
        full_name="Administração Fictícia",
        role=User.Role.THERAPIST,
        onboarding_completed_at=timezone.now(),
    )
    OrganizationMembership.objects.create(
        organization=clinic["organization"],
        user=admin,
        role=OrganizationMembership.Role.ADMIN,
        status=OrganizationMembership.Status.ACTIVE,
    )
    CommunicationAutomation.objects.filter(organization=clinic["organization"]).update(owner=admin)
    _activate(clinic, "appointment.created")
    with django_capture_on_commit_callbacks(execute=True):
        _appointment(clinic, _future())
    assert _communications(clinic, "appointment.created").count() == 1


def test_inactive_template_skips_automation(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "appointment.created")
    automation = CommunicationAutomation.objects.get(event_type="appointment.created")
    copy = CommunicationTemplate.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        name="Cópia inativa",
        slug="copia-inativa",
        category=automation.template.category,
        channel=automation.template.channel,
        subject_template="Assunto",
        body_template="Olá, {{patient_name}}.",
        is_active=False,
    )
    automation.template = copy
    automation.save()
    with django_capture_on_commit_callbacks(execute=True):
        _appointment(clinic, _future())
    run = CommunicationAutomationRun.objects.get(automation=automation)
    assert run.skip_reason == "template_inactive"
    assert not _communications(clinic, "appointment.created").exists()


# Formulários e documentos ---------------------------------------------------


def _form(clinic) -> TherapeuticForm:
    return TherapeuticForm.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        created_by=clinic["therapist"],
        updated_by=clinic["therapist"],
        name="Questionário fictício",
    )


def test_form_assigned_sends_link(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "form.assigned")
    with django_capture_on_commit_callbacks(execute=True):
        FormSubmission.objects.create(
            organization=clinic["organization"],
            owner=clinic["therapist"],
            form=_form(clinic),
            patient=clinic["patient"],
            status=FormSubmission.Status.DRAFT,
        )
    communication = _communications(clinic, "form.assigned").get()
    assert "/comunicacoes/acao/" in communication.body
    assert process_due_communications()["processed"] == 1


def test_form_reminder_is_capped_and_keeps_sent_link(clinic):
    _activate(clinic, "form.due_soon")
    submission = FormSubmission.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        form=_form(clinic),
        patient=clinic["patient"],
        status=FormSubmission.Status.DRAFT,
    )
    FormSubmission.objects.filter(pk=submission.pk).update(created_at=timezone.now() - timedelta(hours=25))
    assert schedule_operational_automations()["forms"] == 1
    sent_token = PublicCommunicationActionToken.objects.get(
        form_submission=submission,
        revoked_at__isnull=True,
    )
    # Uma segunda rodada no mesmo período não revoga o link que já foi enviado.
    assert schedule_operational_automations()["forms"] == 0
    sent_token.refresh_from_db()
    assert sent_token.revoked_at is None

    for days, expected in ((4, 1), (7, 1), (10, 0)):
        FormSubmission.objects.filter(pk=submission.pk).update(
            created_at=timezone.now() - timedelta(days=days, hours=1)
        )
        assert schedule_operational_automations()["forms"] == expected
    assert _communications(clinic, "form.due_soon").count() == 3


def _document(clinic, **extra) -> GeneratedDocument:
    return GeneratedDocument.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        professional=clinic["therapist"],
        patient=clinic["patient"],
        title="Declaração fictícia",
        document_type="declaration",
        category="declaracao",
        document_number="DOC-0001",
        template_name_snapshot="Modelo fictício",
        professional_name_snapshot="Terapeuta Automações",
        **extra,
    )


def test_document_available_sends_link(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "document.available")
    with django_capture_on_commit_callbacks(execute=True):
        _document(clinic, status=GeneratedDocument.Status.COMPLETED)
    communication = _communications(clinic, "document.available").get()
    assert "/comunicacoes/acao/" in communication.body


def test_signature_reminder_from_scheduler(clinic):
    _activate(clinic, "document.signature_requested")
    document = _document(clinic, status=GeneratedDocument.Status.COMPLETED)
    request = DocumentSignatureRequest.objects.create(
        organization=document.organization,
        document=document,
        requested_by=document.owner,
        signer_role="patient",
        signer_name="Paciente Fictícia",
        signer_email="paciente@example.test",
        expires_at=timezone.now() + timedelta(days=10),
    )
    DocumentSignatureRequest.objects.filter(pk=request.pk).update(created_at=timezone.now() - timedelta(hours=30))
    assert schedule_operational_automations()["documents"] == 1
    assert schedule_operational_automations()["documents"] == 0
    assert process_due_communications()["processed"] == 1


# Financeiro ------------------------------------------------------------------


def _charge(clinic, due_in_days: int, **extra) -> FinancialTransaction:
    return FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        transaction_type="income",
        amount=Decimal("150.00"),
        payment_status=extra.pop("payment_status", "pending"),
        due_date=timezone.localdate() + timedelta(days=due_in_days),
        **extra,
    )


def test_payment_due_soon_once_per_due_date(clinic):
    _activate(clinic, "financial.payment_due_soon")
    _charge(clinic, due_in_days=2)
    assert schedule_operational_automations()["finance"] == 1
    assert schedule_operational_automations()["finance"] == 0
    body = _communications(clinic, "financial.payment_due_soon").get().body
    assert "R$ 150.00" in body


def test_payment_overdue_respects_age_limit(clinic):
    _activate(clinic, "financial.payment_overdue")
    _charge(clinic, due_in_days=-3)
    _charge(clinic, due_in_days=-40)
    assert schedule_operational_automations()["finance"] == 1
    assert schedule_operational_automations()["finance"] == 0


def test_payment_confirmed_cancels_pending_reminders(clinic, django_capture_on_commit_callbacks):
    _activate(clinic, "financial.payment_due_soon", "financial.payment_confirmed")
    charge = _charge(clinic, due_in_days=2)
    CommunicationAutomation.objects.filter(event_type="financial.payment_due_soon").update(
        delay_value=1,
        delay_unit=CommunicationAutomation.DelayUnit.DAYS,
    )
    schedule_operational_automations()
    pending = _communications(clinic, "financial.payment_due_soon").get()
    assert pending.status == Communication.Status.SCHEDULED

    with django_capture_on_commit_callbacks(execute=True):
        charge.payment_status = FinancialTransaction.PaymentStatus.PAID
        charge.paid_amount = charge.amount
        charge.paid_at = timezone.now()
        charge.save()

    pending.refresh_from_db()
    assert pending.status == Communication.Status.CANCELED
    assert _communications(clinic, "financial.payment_confirmed").count() == 1


def test_package_ending_once_per_balance(clinic):
    _activate(clinic, "financial.package_ending")
    package = PatientPackage.objects.create(
        organization=clinic["organization"],
        patient=clinic["patient"],
        therapist=clinic["therapist"],
        name="Pacote fictício",
        sessions_contracted=4,
        sessions_used=2,
        total_value=600,
    )
    assert schedule_operational_automations()["packages"] == 1
    assert schedule_operational_automations()["packages"] == 0
    PatientPackage.objects.filter(pk=package.pk).update(sessions_used=3)
    assert schedule_operational_automations()["packages"] == 1


# Fila e canais ---------------------------------------------------------------


def test_process_command_runs_scheduler_and_queue(clinic):
    _activate(clinic, "financial.payment_due_soon")
    _charge(clinic, due_in_days=1)
    output = StringIO()
    call_command(
        "process_communications",
        "--once",
        "--automations-every",
        "1",
        stdout=output,
    )
    text = output.getvalue()
    assert "financeiro=1" in text
    assert "processadas=1" in text
    assert len(mail.outbox) == 1


def test_failed_channel_validation_keeps_error_state(clinic):
    config = CommunicationChannelConfig.objects.get(
        organization=clinic["organization"],
        channel=Communication.Channel.SMS,
    )
    config.provider = "twilio"
    config.save()
    with pytest.raises(ValidationError):
        validate_channel_configuration(config)
    config.refresh_from_db()
    assert config.connection_status == CommunicationChannelConfig.ConnectionStatus.INCOMPLETE
    assert config.last_error_code == "INVALID_INPUT"


def test_channel_test_only_goes_to_own_contact(clinic):
    client = APIClient()
    client.force_authenticate(clinic["therapist"])
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))

    blocked = client.post(
        "/api/v1/communications/channels/email/test/",
        {"destination": "terceiro@example.test"},
        format="json",
    )
    assert blocked.status_code == 400
    assert mail.outbox == []

    allowed = client.post(
        "/api/v1/communications/channels/email/test/",
        {},
        format="json",
    )
    assert allowed.status_code == 202
    assert mail.outbox[-1].to == ["automacoes.terapeuta@example.test"]


# Provedores externos (com respostas simuladas; nada sai da máquina) ---------


class _FakeResponse:
    def __init__(self, status_code: int, payload: dict | None = None):
        self.status_code = status_code
        self._payload = payload or {}

    def json(self):
        return self._payload


def _external_config(clinic, channel, provider, metadata, secrets):
    config = CommunicationChannelConfig.objects.get(
        organization=clinic["organization"],
        channel=channel,
    )
    config.provider = provider
    config.metadata = metadata
    config.set_credentials(secrets)
    config.save()
    return config


def test_twilio_sms_uses_international_format(clinic, monkeypatch):
    from ..integrations.providers import get_provider
    from ..integrations.providers import sms as sms_module

    sent: dict = {}
    monkeypatch.setattr(sms_module.httpx, "get", lambda *a, **k: _FakeResponse(200))

    def fake_post(url, **kwargs):
        sent.update(kwargs["data"])
        return _FakeResponse(201, {"sid": "SM-ficticio", "status": "queued"})

    monkeypatch.setattr(sms_module.httpx, "post", fake_post)
    config = _external_config(
        clinic,
        Communication.Channel.SMS,
        "twilio",
        {"account_sid": "AC-ficticio", "sender": "21900000000"},
        {"auth_token": "token-ficticio"},
    )
    result = get_provider(config.channel, config=config).send_test(clinic["therapist"], "5521999990000")
    assert result.provider_message_id == "SM-ficticio"
    assert sent["To"] == "+5521999990000"
    assert sent["From"] == "+5521900000000"


def test_whatsapp_cloud_sends_text_message(clinic, monkeypatch):
    from ..integrations.providers import get_provider
    from ..integrations.providers import whatsapp as whatsapp_module

    sent: dict = {}
    monkeypatch.setattr(whatsapp_module.httpx, "get", lambda *a, **k: _FakeResponse(200))

    def fake_post(url, **kwargs):
        sent.update(kwargs["json"])
        return _FakeResponse(200, {"messages": [{"id": "wamid.ficticio"}]})

    monkeypatch.setattr(whatsapp_module.httpx, "post", fake_post)
    config = _external_config(
        clinic,
        Communication.Channel.WHATSAPP,
        "meta_cloud",
        {"phone_number_id": "123456", "business_account_id": "654321"},
        {"access_token": "token-ficticio", "verify_token": "verificacao-ficticia"},
    )
    result = get_provider(config.channel, config=config).send_test(clinic["therapist"], "5521999990000")
    assert result.provider_message_id == "wamid.ficticio"
    assert sent["to"] == "5521999990000"
    assert sent["type"] == "text"


def test_whatsapp_manual_prepares_link_for_confirmation(clinic):
    from ..integrations.providers import get_provider

    config = CommunicationChannelConfig.objects.get(
        organization=clinic["organization"],
        channel=Communication.Channel.WHATSAPP_MANUAL,
    )
    result = get_provider(config.channel, config=config).send_test(clinic["therapist"], "5521999990000")
    assert result.metadata["manual_url"].startswith("https://wa.me/5521999990000?text=")
    assert result.status == Communication.Status.DRAFT


def test_template_api_creates_without_slug_and_blocks_unknown_variable(clinic, monkeypatch):
    from ..views import templates as template_views

    # O limite do plano tem teste próprio; aqui vale só o contrato da API.
    monkeypatch.setattr(template_views, "enforce_template_creation", lambda user: None)
    client = APIClient()
    client.force_authenticate(clinic["therapist"])
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    created = client.post(
        "/api/v1/communications/templates/",
        {
            "name": "Lembrete fictício",
            "channel": "email",
            "category": "patient_message",
            "subject_template": "Olá",
            "body_template": "Olá, {{patient_name}}.",
        },
        format="json",
    )
    assert created.status_code == 201, created.data
    assert created.data["slug"].startswith("lembrete-ficticio-")
    blocked = client.post(
        "/api/v1/communications/templates/",
        {
            "name": "Inválido",
            "channel": "email",
            "category": "other",
            "body_template": "{{diagnostico}}",
        },
        format="json",
    )
    assert blocked.status_code == 400


# Isolamento entre clínicas -----------------------------------------------------


def test_scheduled_automations_never_mix_clinics(django_capture_on_commit_callbacks):
    """O agendador roda para todas as clínicas de uma vez: cada envio fica na sua."""

    clinics = [_make_clinic("clinica-a", "Terapeuta A"), _make_clinic("clinica-b", "Terapeuta B")]
    for item in clinics:
        _activate(item, "appointment.reminder_due", "financial.payment_overdue")
        with django_capture_on_commit_callbacks(execute=True):
            _appointment(item, _future(days=3))
        FinancialTransaction.objects.create(
            organization=item["organization"],
            therapist=item["therapist"],
            patient=item["patient"],
            transaction_type="income",
            amount=Decimal("150.00"),
            payment_status="pending",
            due_date=timezone.localdate() - timedelta(days=3),
        )

    schedule_operational_automations()
    _send_all_due()

    communications = Communication.objects.select_related("patient", "template", "appointment", "financial_transaction")
    assert communications.count() >= 4
    for item in communications:
        organization = item.organization_id
        assert item.patient.organization_id == organization
        assert item.template is None or item.template.organization_id in (None, organization)
        assert item.appointment is None or item.appointment.organization_id == organization
        assert item.financial_transaction is None or item.financial_transaction.organization_id == organization
        assert not item.recipients.exclude(patient__organization_id=organization).exists()
    for message in mail.outbox:
        clinic_of = {c["patient"].email: c for c in clinics}[message.to[0]]
        other = next(c for c in clinics if c is not clinic_of)
        assert other["patient"].full_name not in message.body
        assert other["therapist"].full_name not in message.body
