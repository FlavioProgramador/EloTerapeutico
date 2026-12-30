"""Casos levantados na revisão das capacidades de agenda, financeiro e sugestões."""

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.assistant.services.suggestions import build_suggestions
from apps.assistant.services.tools import ToolError
from apps.assistant.services.tools import agenda_routine as routine
from apps.communications.models import CommunicationAutomation, CommunicationTemplate
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, WaitlistEntry

from .test_agenda_routine_tools import _ctx, _run, _session, colleague  # noqa: F401
from .test_conversations import CHAT, SETTINGS
from .test_finance_routine_tools import _charge, _done
from .test_finance_routine_tools import _ctx as _finance_ctx
from .test_tools import _client, _message

pytestmark = pytest.mark.django_db


def _weekday(days=3):
    day = timezone.localdate() + timedelta(days=days)
    while day.weekday() > 4:
        day += timedelta(days=1)
    return day


def _patient(clinic, name, therapist):
    return Patient.objects.create(organization=clinic["organization"], therapist=therapist, full_name=name)


def _offered(text):
    """Horários oferecidos, sem a parte da lista de espera."""

    return text.split("Na lista de espera")[0].split("Ninguém da lista")[0]


# --- valores zerados ---


@pytest.mark.parametrize("value", [0, "0", 0.0])
def test_zero_payment_is_refused_instead_of_becoming_the_balance(clinic, value):
    ctx = _finance_ctx(clinic)
    with pytest.raises(ToolError):
        _run(ctx, "propor_pagamento", cobranca_id=_charge(clinic).pk, forma="pix", valor=value)
    assert ctx.actions == []


def test_zero_charge_is_refused_instead_of_using_the_registered_value(clinic):
    Patient.objects.filter(pk=clinic["patient"].pk).update(session_value=Decimal("150.00"))
    ctx = _finance_ctx(clinic)
    ctx.tokens.token(clinic["patient"].pk)
    with pytest.raises(ToolError):
        _run(ctx, "propor_cobranca", paciente="P1", valor=0)
    _run(ctx, "propor_cobranca", paciente="P1")
    assert ctx.actions[0]["payload"]["amount"] == 150.0


def test_charge_card_lists_each_session(clinic):
    first, second = _done(clinic, days=5), _done(clinic, days=3)
    ctx = _finance_ctx(clinic)
    _run(ctx, "propor_cobrancas_sessoes")
    summary = ctx.actions[0]["summary"]
    for session in (first, second):
        when = f"{timezone.localtime(session.start_time):%d/%m/%Y %H:%M}"
        assert any(line.startswith("[P1], ") and when in line and "R$ 180,00" in line for line in summary)
    assert any(line.startswith("Total: R$ 360,00") for line in summary)


# --- horários livres ---


def test_free_slots_default_to_the_patients_therapist(clinic, colleague):  # noqa: F811
    day = _weekday()
    days = (day - timezone.localdate()).days
    # A dona tem o dia livre; quem atende a paciente está ocupada às 10h.
    _session(clinic, days=days, hour=10, status=Appointment.Status.SCHEDULED)
    ctx = _ctx(clinic, "owner")
    ctx.tokens.token(clinic["patient"].pk)
    args = {"de": day.isoformat(), "ate": day.isoformat(), "duracao_minutos": 50, "paciente": "P1"}
    assert "10:00" not in _offered(_run(ctx, "horarios_livres", **args))
    with pytest.raises(ToolError):
        _run(ctx, "horarios_livres", **args, profissional="Colega Ficticia")


def test_waitlist_match_skips_whoever_is_busy_with_a_colleague(clinic, colleague):  # noqa: F811
    day = _weekday()
    busy = _patient(clinic, "Paciente Ocupada", clinic["therapist"])
    WaitlistEntry.objects.create(organization=clinic["organization"], patient=busy)
    start = timezone.localtime().replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(
        days=(day - timezone.localdate()).days
    )
    Appointment.objects.create(
        organization=clinic["organization"],
        therapist=colleague,
        patient=busy,
        start_time=start + timedelta(hours=6),
        end_time=start + timedelta(hours=23),
        session_value=Decimal("150.00"),
        status=Appointment.Status.SCHEDULED,
    )
    text = _run(_ctx(clinic), "horarios_livres", de=day.isoformat(), ate=day.isoformat())
    assert "Horários livres" in text and "Ninguém da lista de espera" in text


def test_waitlist_is_scanned_past_the_display_limit(clinic, monkeypatch):
    monkeypatch.setattr(routine, "MAX_WAITING", 2)
    day = _weekday()
    therapist, organization = clinic["therapist"], clinic["organization"]
    for index in range(3):
        # Só aceitam outro dia da semana: não combinam.
        WaitlistEntry.objects.create(
            organization=organization,
            patient=_patient(clinic, f"Paciente Sem Encaixe {index}", therapist),
            weekdays=[(day.weekday() + 1) % 7],
        )
    matching = [_patient(clinic, f"Paciente Encaixa {index}", therapist) for index in range(3)]
    for patient in matching:
        WaitlistEntry.objects.create(organization=organization, patient=patient)
    ctx = _ctx(clinic)
    text = _run(ctx, "horarios_livres", de=day.isoformat(), ate=day.isoformat())
    assert set(ctx.tokens.refs.values()) == {matching[0].pk, matching[1].pk}
    assert "e mais 1" in text


# --- desfecho das sessões ---


@pytest.mark.parametrize("listed", [True, False])
def test_truncated_outcome_card_says_so(clinic, monkeypatch, listed):
    monkeypatch.setattr(routine, "MAX_OUTCOMES", 2)
    sessions = [_session(clinic, days=-day) for day in (4, 3, 2)]
    ctx = _ctx(clinic)
    args = {"sessoes": [{"sessao_id": item.pk} for item in sessions]} if listed else {}
    result = _run(ctx, "propor_desfecho_sessoes", **args)
    [action] = ctx.actions
    assert len(action["payload"]["sessions"]) == 2
    assert any(line.startswith("Atenção: 1 sessão ficou de fora") for line in action["summary"])
    assert "1" in result and "de fora" in result


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_partial_progress_survives_a_reload(post, clinic):
    first, second = _session(clinic, days=-3), _session(clinic, days=-2)
    post.side_effect = [_message(tool_calls=[("propor_desfecho_sessoes", {})]), _message("Confira.")]
    client = _client(clinic["therapist"], clinic["organization"])
    response = client.post(CHAT, {"task": "livre", "message": "registre", "sources": ["agenda"]}, format="json")
    action = response.data["actions"][0]
    conversation = f"/api/v1/assistant/conversations/{response.data['conversation']['id']}/"
    url = f"{conversation}messages/{response.data['message_id']}/actions/{action['id']}/"

    def saved():
        return client.get(conversation).data["messages"][-1]["actions"][0]

    marks = {str(first.pk): "completed", str(second.pk): "missed"}
    body = {"status": "proposed", "result": {"outcomes": marks, "registered": [first.pk]}}
    assert client.post(url, body, format="json").status_code == 200
    card = saved()
    assert card["status"] == "proposed"
    assert [(row["outcome"], row.get("registered", False)) for row in card["payload"]["sessions"]] == [
        ("completed", True),
        ("missed", False),
    ]

    # Descartar o resto não apaga o que já foi registrado nem mostra a marca que não valeu.
    assert client.post(url, {"status": "dismissed", "result": {"outcomes": marks, "registered": []}}, format="json").status_code == 200
    rows = saved()["payload"]["sessions"]
    assert [(row["outcome"], row.get("registered", False)) for row in rows] == [("completed", True), (None, False)]
    # Encerrado não volta a ser proposta.
    assert client.post(url, body, format="json").status_code == 400


# --- sugestão de lembrete ---


def test_only_an_appointment_reminder_hides_the_suggestion(clinic):
    owner, organization = clinic["owner"], clinic["organization"]
    template = CommunicationTemplate.objects.create(
        organization=organization, owner=owner, name="Modelo", slug="modelo", category="patient_message", channel="email", body_template="Olá"
    )
    automation = CommunicationAutomation.objects.create(
        organization=organization,
        owner=owner,
        name="Cobrança",
        event_type="financial.payment_due_soon",
        channel="email",
        template=template,
        is_active=True,
    )
    assert OrganizationMembership.objects.filter(user=owner, organization=organization).exists()

    def keys():
        return {item["key"] for item in build_suggestions(_ctx(clinic, "owner"), timezone.localtime())}

    assert "no_reminders" in keys()
    CommunicationAutomation.objects.filter(pk=automation.pk).update(event_type="appointment.reminder_due")
    assert "no_reminders" not in keys()
