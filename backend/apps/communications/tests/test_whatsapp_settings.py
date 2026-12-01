"""WhatsApp da clínica (dados fictícios): interruptores, modelos da Meta, avisos e papéis."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta

import pytest
from django.utils import timezone

from apps.communications.integrations.providers.whatsapp import WhatsAppCloudProvider
from apps.communications.models import (
    Communication,
    CommunicationAutomation,
    CommunicationAutomationRun,
    CommunicationChannelConfig,
    PublicCommunicationActionToken,
    WhatsAppSettings,
)
from apps.communications.services import whatsapp as service
from apps.communications.services.dispatch import dispatch_communication
from apps.communications.services.public_actions import handle_public_action
from apps.communications.services.scheduled_operations import _schedule_birthdays, schedule_operational_automations
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.finances.models import FinancialTransaction
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role
URL = "/api/v1/communications/whatsapp/"
PHONE = "5511955554444"


@pytest.fixture
def team():
    owner = make_user("dona.whats@example.test", "Dona Fictícia")
    org = make_organization(owner, "clinica-whats")
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    people = {"owner": owner}
    for role in (Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER):
        user = make_user(f"{role}.whats@example.test", f"Pessoa {role}")
        add_member(org, user, role, default=True)
        people[str(role)] = user
    return {"org": org, "patient": make_patient(org, people["therapist"]), **people}


def api(team, who="owner"):
    return client_for(team[who], team["org"])


def patch(team, who="owner", **data):
    return api(team, who).patch(URL, data, format="json")


def toggle(team, key, enabled=True, **extra):
    response = patch(team, message={"key": key, "enabled": enabled, **extra})
    assert response.status_code == 200, response.content
    return response


def connect(team):
    config, _ = CommunicationChannelConfig.objects.update_or_create(
        organization=team["org"],
        channel=Communication.Channel.WHATSAPP,
        defaults={
            "owner": team["owner"],
            "provider": "meta_cloud",
            "is_active": True,
            "connection_status": CommunicationChannelConfig.ConnectionStatus.CONFIGURED,
            "metadata": {"phone_number_id": "1"},
        },
    )
    config.set_credentials({"access_token": "ficticio"})
    config.save()
    return config


def message(response, key):
    return next(item for item in response.json()["messages"] if item["key"] == key)


def session(team, hours=72, **extra):
    start = timezone.now() + timedelta(hours=hours)
    return Appointment.objects.create(
        organization=team["org"], patient=team["patient"], therapist=team["therapist"],
        start_time=start, end_time=start + timedelta(minutes=50), session_value=100, **extra,
    )


def sent(event):
    return Communication.objects.filter(source_event=event)


# --- Interruptores --------------------------------------------------------------------


def test_nothing_is_on_by_default_and_reading_creates_nothing(team):
    data = api(team).get(URL).json()
    assert data["mode"] == "whatsapp_manual" and not any(item["enabled"] for item in data["messages"])
    assert not WhatsAppSettings.objects.exists()
    assert not CommunicationAutomation.objects.filter(template__slug__startswith="whatsapp-").exists()


def test_toggle_creates_one_automation_and_other_switches_stay_off(team):
    toggle(team, "reminder")
    toggle(team, "reminder", False)
    toggle(team, "reminder")
    automation = CommunicationAutomation.objects.get(template__slug="whatsapp-reminder")
    assert automation.is_active and automation.channel == "whatsapp_manual" and automation.delay_value == 24
    assert CommunicationAutomation.objects.filter(is_active=True).count() == 1


def test_changing_lead_or_text_does_not_turn_anything_on(team):
    patch(team, message={"key": "reminder", "lead": 48})
    patch(team, message={"key": "birthday", "body": "Parabéns, {{patient_name}}!"})
    assert not CommunicationAutomation.objects.filter(is_active=True).exists()
    assert message(api(team).get(URL), "reminder")["lead"] == 48


@pytest.mark.parametrize(
    "data",
    [
        {"mode": "sms"},
        {"message": {"enabled": True}},
        {"message": {"key": "outra", "enabled": True}},
        {"message": {"key": "reminder", "lead": 2}},
        {"message": {"key": "reminder_2h", "lead": 24}},
        {"message": {"key": "reminder", "body": "  "}},
        {"message": {"key": "reminder", "body": "x" * 1001}},
        {"message": {"key": "reminder", "body": "{{payment_amount}}"}},
        {"message": {"key": "reminder", "body": "{{diagnosis}}"}},
        {"message": {"key": "reminder", "body": "{{Patient_Name}}"}},
        {"message": {"key": "reminder", "body": "<script>x</script>"}},
        {"message": {"key": "clinic_alert", "body": "{{patient_name}}"}},
        {"message": {"key": "reminder", "meta_name": "Com Espaço"}},
        {"otp_meta_name": "../x"},
        {"clinic_phone": "123"},
    ],
)
def test_invalid_changes_are_refused_and_nothing_is_saved(team, data):
    assert patch(team, **data).status_code == 400
    assert not WhatsAppSettings.objects.exists() and not CommunicationAutomation.objects.filter(is_active=True).exists()


def test_api_mode_needs_a_connected_number(team):
    assert patch(team, mode="whatsapp").status_code == 400
    connect(team)
    toggle(team, "reminder")
    assert patch(team, mode="whatsapp").status_code == 200
    assert CommunicationAutomation.objects.get(template__slug="whatsapp-reminder").channel == "whatsapp"


def test_email_automation_is_reported_and_never_changed(team):
    api(team).get("/api/v1/communications/automations/")
    from apps.communications.services.automations import ensure_default_automations

    ensure_default_automations(team["owner"], organization=team["org"])
    CommunicationAutomation.objects.filter(name="Pagamento próximo do vencimento").update(is_active=True)
    assert message(api(team).get(URL), "payment")["email_active"]
    toggle(team, "payment")
    toggle(team, "payment", False)
    email = CommunicationAutomation.objects.get(name="Pagamento próximo do vencimento")
    assert email.is_active and email.channel == "email"


# --- Lembretes ------------------------------------------------------------------------


def test_reminder_is_scheduled_and_turning_off_withdraws_it(team, django_capture_on_commit_callbacks):
    toggle(team, "reminder")
    with django_capture_on_commit_callbacks(execute=True):
        appointment = session(team)
    queued = sent("appointment.reminder_due").get()
    assert queued.status == "scheduled" and queued.channel == "whatsapp_manual"
    assert abs(queued.scheduled_at - (appointment.start_time - timedelta(hours=24))) < timedelta(minutes=1)
    toggle(team, "reminder", False)
    queued.refresh_from_db()
    assert queued.status == "canceled"
    schedule_operational_automations()
    assert not sent("appointment.reminder_due").exclude(status="canceled").exists()
    # Religar volta a agendar a mesma sessão, uma vez só.
    toggle(team, "reminder")
    schedule_operational_automations()
    schedule_operational_automations()
    assert sent("appointment.reminder_due").filter(status="scheduled").count() == 1


def test_changing_lead_moves_what_was_already_queued(team, django_capture_on_commit_callbacks):
    toggle(team, "reminder")
    with django_capture_on_commit_callbacks(execute=True):
        appointment = session(team)
    patch(team, message={"key": "reminder", "lead": 6})
    schedule_operational_automations()
    queued = sent("appointment.reminder_due").get(status="scheduled")
    assert abs(queued.scheduled_at - (appointment.start_time - timedelta(hours=6))) < timedelta(minutes=1)


def test_message_already_sent_is_never_repeated(team, django_capture_on_commit_callbacks):
    toggle(team, "reminder")
    with django_capture_on_commit_callbacks(execute=True):
        session(team)
    sent("appointment.reminder_due").update(status="sent")
    patch(team, message={"key": "reminder", "body": "Novo texto, {{patient_name}}."})
    schedule_operational_automations()
    assert sent("appointment.reminder_due").count() == 1


def test_text_uses_the_clinic_of_the_patient(team):
    team["therapist"].clinic_name = "Consultório pessoal"
    team["therapist"].save()
    toggle(team, "birthday")
    team["patient"].birth_date = date(1990, 5, 10)
    team["patient"].save()
    _schedule_birthdays(now=datetime(2026, 5, 10, 13, tzinfo=UTC))
    body = sent(service.BIRTHDAY_EVENT).get().body
    assert team["org"].name in body and "Consultório pessoal" not in body


# --- Aniversário ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("born", "now", "expected"),
    [
        (date(1990, 5, 10), datetime(2026, 5, 10, 12, 0, tzinfo=UTC), 1),  # 9h em São Paulo
        (date(1990, 5, 10), datetime(2026, 5, 10, 11, 59, tzinfo=UTC), 0),
        (date(1990, 5, 10), datetime(2026, 5, 10, 23, 30, tzinfo=UTC), 0),  # 20h30: tarde demais
        (date(1990, 5, 10), datetime(2026, 5, 11, 13, tzinfo=UTC), 0),
        (date(1992, 2, 29), datetime(2027, 2, 28, 13, tzinfo=UTC), 1),
        (date(1992, 2, 29), datetime(2028, 2, 28, 13, tzinfo=UTC), 0),
        (date(1992, 2, 29), datetime(2028, 2, 29, 13, tzinfo=UTC), 1),
    ],
)
def test_birthday_day_and_hour(team, born, now, expected):
    toggle(team, "birthday")
    team["patient"].birth_date = born
    team["patient"].save()
    assert _schedule_birthdays(now=now) == expected
    assert _schedule_birthdays(now=now + timedelta(seconds=30)) == 0
    assert sent(service.BIRTHDAY_EVENT).count() == expected


def test_birthday_skips_who_left_and_who_opted_out(team):
    toggle(team, "birthday")
    now = datetime(2026, 5, 10, 13, tzinfo=UTC)
    team["patient"].birth_date = date(1990, 5, 10)
    team["patient"].save()
    team["patient"].deactivate()
    assert _schedule_birthdays(now=now) == 0
    team["patient"].activate()
    from apps.communications.services.preferences import get_or_create_preference

    preference = get_or_create_preference(team["therapist"], team["patient"])
    preference.general_opt_out = True
    preference.save()
    assert _schedule_birthdays(now=now) == 0


# --- Cobrança -------------------------------------------------------------------------


def charge(team, days):
    return FinancialTransaction.objects.create(
        organization=team["org"], patient=team["patient"], therapist=team["therapist"], transaction_type="income",
        amount=100, due_date=timezone.localdate() + timedelta(days=days),
    )


@pytest.mark.parametrize(("lead", "days", "expected"), [(1, 1, 1), (1, 2, 0), (7, 7, 1), (7, 8, 0), (3, 0, 1)])
def test_payment_lead_belongs_to_each_clinic(team, lead, days, expected):
    toggle(team, "payment", lead=lead)
    charge(team, days)
    schedule_operational_automations()
    schedule_operational_automations()
    assert sent("financial.payment_due_soon").count() == expected


def test_longer_whatsapp_lead_does_not_anticipate_the_email(team):
    from apps.communications.services.automations import ensure_default_automations

    ensure_default_automations(team["owner"], organization=team["org"])
    CommunicationAutomation.objects.filter(name="Pagamento próximo do vencimento").update(is_active=True)
    toggle(team, "payment", lead=7)
    charge(team, 6)
    schedule_operational_automations()
    assert list(sent("financial.payment_due_soon").values_list("channel", flat=True)) == ["whatsapp_manual"]


@pytest.mark.parametrize("kind", ["financial", "guardian", "patient"])
def test_payment_goes_to_who_pays(team, kind):
    patient = team["patient"]
    if kind == "financial":
        patient.financial_responsible_name, patient.financial_responsible_phone = "Pagadora Fictícia", "11911111111"
    if kind in {"financial", "guardian"}:
        patient.guardian_name, patient.guardian_phone = "Responsável Fictício", "11922222222"
    patient.save()
    toggle(team, "payment")
    charge(team, 1)
    schedule_operational_automations()
    communication = sent("financial.payment_due_soon").get()
    name, phone = {
        "financial": ("Pagadora Fictícia", "5511911111111"),
        "guardian": ("Responsável Fictício", "5511922222222"),
        "patient": ("Paciente Fictício", "5521999999999"),
    }[kind]
    recipient = communication.recipients.get()
    assert recipient.destination == phone and recipient.name == name and name in communication.body


def test_paid_charge_gets_no_reminder(team):
    toggle(team, "payment")
    current = charge(team, 1)
    FinancialTransaction.objects.filter(pk=current.pk).update(payment_status="paid", paid_amount=100)
    schedule_operational_automations()
    assert not sent("financial.payment_due_soon").exists()


# --- Cancelamento ---------------------------------------------------------------------


def cancel(team, appointment, **extra):
    return api(team, "therapist").post(
        f"/api/v1/scheduling/appointments/{appointment.pk}/cancel/",
        {"cancellation_reason": "Motivo fictício", "scope": "occurrence", **extra},
        format="json",
    )


def test_cancel_notice_needs_switch_and_choice(team, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        assert cancel(team, session(team), notify_patient=True).json()["patient_notified"] is False
    toggle(team, "cancel")
    with django_capture_on_commit_callbacks(execute=True):
        assert "patient_notified" not in cancel(team, session(team, 80)).json()
    assert not sent(service.CANCEL_NOTICE_EVENT).exists()
    with django_capture_on_commit_callbacks(execute=True):
        assert cancel(team, session(team, 90), notify_patient=True).json()["patient_notified"] is True
    # O cancelamento limpa a fila da sessão, mas não o próprio aviso.
    assert sent(service.CANCEL_NOTICE_EVENT).get().status == "queued"
    assert "Motivo fictício" not in sent(service.CANCEL_NOTICE_EVENT).get().body


def test_failed_cancel_sends_nothing(team):
    toggle(team, "cancel")
    appointment = session(team)
    assert cancel(team, appointment, notify_patient=True, cancellation_reason="").status_code == 400
    assert not sent(service.CANCEL_NOTICE_EVENT).exists()


# --- Aviso à clínica ------------------------------------------------------------------


def test_clinic_alert_needs_api_and_phone(team):
    assert patch(team, message={"key": "clinic_alert", "enabled": True}).status_code == 400
    connect(team)
    patch(team, mode="whatsapp")
    assert patch(team, message={"key": "clinic_alert", "enabled": True}).status_code == 400
    assert patch(team, clinic_phone="(11) 95555-4444", message={"key": "clinic_alert", "enabled": True}).status_code == 200
    # Sem telefone ou sem API, o aviso se desliga.
    patch(team, clinic_phone="")
    assert not WhatsAppSettings.objects.get().clinic_alert


def alert_on(team):
    connect(team)
    patch(team, mode="whatsapp")
    patch(team, clinic_phone=PHONE, message={"key": "clinic_alert", "enabled": True})


def test_absence_alert_goes_to_the_clinic_without_patient_data(team, django_capture_on_commit_callbacks):
    alert_on(team)
    appointment = session(team)
    _, raw = PublicCommunicationActionToken.issue(
        owner=team["therapist"], patient=team["patient"], appointment=appointment,
        purpose=PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT,
    )
    with django_capture_on_commit_callbacks(execute=True):
        handle_public_action(raw, "confirm")
    assert not sent(service.CLINIC_ALERT_EVENT).exists()
    with django_capture_on_commit_callbacks(execute=True):
        handle_public_action(raw, "cancel-request", note="Recado privado")
    with django_capture_on_commit_callbacks(execute=True):
        handle_public_action(raw, "cancel-request", note="Recado privado")
    communication = sent(service.CLINIC_ALERT_EVENT).get()
    assert communication.recipients.get().destination == PHONE
    assert "Paciente Fictício" not in communication.body and "Recado" not in communication.body


def test_only_the_registered_phone_can_receive_clinic_messages(team):
    from apps.communications.services.creation import create_communication

    alert_on(team)
    with pytest.raises(Exception, match="próprio usuário"):
        create_communication(
            owner=team["therapist"], created_by=None, organization=team["org"], channel="whatsapp",
            category="system_notification", body="x", idempotency_key="k", controlled_destination="5511900000000",
        )


# --- Meta -----------------------------------------------------------------------------


class Response:
    status_code = 200

    @staticmethod
    def json():
        return {"messages": [{"id": "wamid.ficticio"}]}


@pytest.fixture
def meta(monkeypatch):
    calls: list[dict] = []
    monkeypatch.setattr(
        "apps.communications.integrations.providers.whatsapp.httpx.post",
        lambda url, **kwargs: calls.append(kwargs["json"]) or Response(),
    )
    monkeypatch.setattr(WhatsAppCloudProvider, "validate_configuration", lambda self, owner=None: None)
    return calls


def birthday(team):
    toggle(team, "birthday")
    team["patient"].birth_date = date(1990, 5, 10)
    team["patient"].save()
    _schedule_birthdays(now=datetime(2026, 5, 10, 13, tzinfo=UTC))
    communication = sent(service.BIRTHDAY_EVENT).get()
    Communication.objects.filter(pk=communication.pk).update(status="processing")
    return dispatch_communication(communication.pk)


def test_approved_template_is_used_with_values_in_order(team, meta):
    connect(team)
    patch(team, mode="whatsapp", message={"key": "birthday", "meta_name": "parabens_v1"})
    patch(team, message={"key": "birthday", "body": "{{clinic_name}}: oi, {{patient_name}}! {{clinic_name}}"})
    assert birthday(team).status == "sent"
    assert meta[0]["type"] == "template" and meta[0]["template"]["name"] == "parabens_v1"
    values = [item["text"] for item in meta[0]["template"]["components"][0]["parameters"]]
    assert values == [team["org"].name, "Paciente Fictício"]


def test_without_template_the_text_is_sent_as_before(team, meta):
    connect(team)
    patch(team, mode="whatsapp")
    birthday(team)
    assert meta[0]["type"] == "text" and "Feliz aniversário" in meta[0]["text"]["body"]


def test_meta_parameters_are_never_empty_or_multiline(team):
    communication = Communication(organization=team["org"], variables_snapshot={"patient_name": "a\n\n  b", "clinic_name": ""})
    toggle(team, "birthday", meta_name="parabens_v1")
    communication.template = CommunicationAutomation.objects.get(template__slug="whatsapp-birthday").template
    communication.template_snapshot = {"body_template": "{{patient_name}} {{clinic_name}}"}
    assert service.meta_message(communication) == ("parabens_v1", ["a b", "-"])


def test_meta_text_numbers_variables_in_order():
    assert service.meta_text("{{b_x}} {{a}} {{ b_x }}") == "{{1}} {{2}} {{1}}"


def test_manual_mode_prepares_the_message_for_a_person(team):
    communication = birthday(team)
    assert communication.status == "draft" and communication.metadata["manual_url"].startswith("https://wa.me/")


# --- Papéis e isolamento --------------------------------------------------------------


@pytest.mark.parametrize("who", ["therapist", "receptionist"])
def test_roles_without_management_read_but_do_not_change(team, who):
    response = api(team, who).get(URL)
    assert response.status_code == 200 and response.json()["can_manage"] is False
    assert patch(team, who, message={"key": "birthday", "enabled": True}).status_code == 403
    assert not WhatsAppSettings.objects.exists()


@pytest.mark.parametrize("who", ["finance", "viewer"])
def test_roles_without_messages_have_no_access(team, who):
    assert api(team, who).get(URL).status_code == 403
    assert patch(team, who, message={"key": "birthday", "enabled": True}).status_code == 403


def test_other_clinic_is_not_affected(team):
    stranger = make_user("fora.whats@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-whats")
    OrganizationMembership.objects.filter(organization=other, user=stranger).update(role=Role.OWNER)
    toggle(team, "birthday", body="Texto da primeira, {{patient_name}}.")
    patch(team, clinic_phone=PHONE)
    data = client_for(stranger, other).get(URL).json()
    assert data["clinic_phone"] == "" and "Texto da primeira" not in json.dumps(data, ensure_ascii=False)
    client_for(stranger, other).patch(URL, {"message": {"key": "birthday", "enabled": False}}, format="json")
    assert message(api(team).get(URL), "birthday")["enabled"]


def test_withdrawing_does_not_touch_other_automations(team, django_capture_on_commit_callbacks):
    toggle(team, "reminder")
    toggle(team, "reminder_2h")
    with django_capture_on_commit_callbacks(execute=True):
        session(team)
    assert sent("appointment.reminder_due").count() == 2
    toggle(team, "reminder", False)
    assert sent("appointment.reminder_due").filter(status="scheduled").count() == 1
    assert CommunicationAutomationRun.objects.count() == 1
