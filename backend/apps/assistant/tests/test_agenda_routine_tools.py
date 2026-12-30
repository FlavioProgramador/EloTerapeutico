"""Desfecho das sessões, horários livres e bloqueio: propostas, permissões e isolamento."""

import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.assistant.services.context import PatientTokens
from apps.assistant.services.tools import TOOLS_BY_NAME, ToolContext, ToolError, run_tool, tools_for
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, ScheduleBlock, WaitlistEntry
from apps.users.models import User

from .test_conversations import CHAT, SETTINGS
from .test_tools import _client, _message

pytestmark = pytest.mark.django_db

NEW_TOOLS = {"sessoes_sem_desfecho", "propor_desfecho_sessoes", "horarios_livres", "propor_bloqueio"}


def _ctx(clinic, who="therapist"):
    membership = OrganizationMembership.objects.get(user=clinic[who], organization=clinic["organization"])
    return ToolContext(clinic[who], clinic["organization"], membership, PatientTokens(), {"agenda"})


def _run(ctx, name, **args):
    return TOOLS_BY_NAME[name].run(ctx, args)


def _session(clinic, *, days=-1, hour=10, status=Appointment.Status.CONFIRMED, **extra):
    start = timezone.localtime().replace(hour=hour, minute=0, second=0, microsecond=0) + timedelta(days=days)
    fields = {"organization": clinic["organization"], "therapist": clinic["therapist"], "patient": clinic["patient"], **extra}
    return Appointment.objects.create(
        start_time=start, end_time=start + timedelta(minutes=50), session_value=Decimal("150.00"), status=status, **fields
    )


@pytest.fixture
def colleague(clinic):
    user = User.objects.create_user(
        email="lia.colega@example.test", password="TestPassword123!", full_name="Colega Ficticia", role=User.Role.THERAPIST
    )
    OrganizationMembership.objects.create(
        organization=clinic["organization"],
        user=user,
        role=OrganizationMembership.Role.THERAPIST,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    return user


def test_unsaid_outcome_stays_blank_and_nothing_changes(clinic):
    first, second = _session(clinic, days=-2), _session(clinic, days=-1)
    ctx = _ctx(clinic)
    listed = _run(ctx, "sessoes_sem_desfecho")
    assert f"id {first.pk}" in listed and clinic["patient"].full_name not in listed

    _run(ctx, "propor_desfecho_sessoes", sessoes=[{"sessao_id": first.pk, "como": "realizada"}, {"sessao_id": second.pk}])
    [action] = ctx.actions
    assert action["kind"] == "desfecho"
    assert [item["outcome"] for item in action["payload"]["sessions"]] == ["completed", None]
    assert clinic["patient"].full_name not in json.dumps(action, ensure_ascii=False)
    first.refresh_from_db()
    assert first.status == Appointment.Status.CONFIRMED


def test_without_a_list_every_pending_session_enters(clinic):
    _session(clinic, days=-2)
    _session(clinic, days=-1)
    ctx = _ctx(clinic)
    _run(ctx, "propor_desfecho_sessoes", todas_como="falta")
    assert [item["outcome"] for item in ctx.actions[0]["payload"]["sessions"]] == ["missed", "missed"]


@pytest.mark.parametrize("case", ["future", "closed", "colleague", "other_clinic"])
def test_outcome_refuses_sessions_out_of_place(clinic, colleague, case):
    if case == "future":
        session = _session(clinic, days=2)
    elif case == "closed":
        session = _session(clinic, days=-2, status=Appointment.Status.COMPLETED)
    elif case == "colleague":
        session = _session(clinic, days=-2, therapist=colleague)
    else:
        other = Organization.objects.create(
            name="Outra", slug="outra-lia-agenda", organization_type=Organization.Type.CLINIC, created_by=colleague
        )
        patient = Patient.objects.create(organization=other, therapist=colleague, full_name="Paciente De Outra Clinica")
        session = _session(clinic, days=-2, organization=other, therapist=colleague, patient=patient)
    ctx = _ctx(clinic)
    with pytest.raises(ToolError):
        _run(ctx, "propor_desfecho_sessoes", sessoes=[{"sessao_id": session.pk, "como": "realizada"}])
    assert ctx.actions == []


def test_free_slots_skip_sessions_and_match_the_waitlist(clinic):
    from apps.scheduling.selectors import available_slots

    day = timezone.localdate() + timedelta(days=3)
    while day.weekday() > 4:
        day += timedelta(days=1)
    therapist, organization = clinic["therapist"], clinic["organization"]
    free = [s["start"] for s in available_slots(therapist=therapist, target_date=day, duration=50, organization=organization)]
    assert free
    hour = int(free[0][:2])
    _session(clinic, days=(day - timezone.localdate()).days, hour=hour, status=Appointment.Status.SCHEDULED)
    waiting = Patient.objects.create(organization=organization, therapist=therapist, full_name="Paciente Na Espera")
    WaitlistEntry.objects.create(organization=organization, patient=waiting, weekdays=[day.weekday()], notes="Anotacao interna")

    ctx = _ctx(clinic)
    text = _run(ctx, "horarios_livres", de=day.isoformat(), ate=day.isoformat(), duracao_minutos=50)
    offered = text.split("AAAA-MM-DD")[1].splitlines()[0].split("): ")[1]
    assert f"{hour:02d}:00" not in offered.split(", ")
    assert "Na lista de espera" in text and ctx.tokens.refs["P1"] == waiting.pk
    assert "Paciente Na Espera" not in text and "Anotacao interna" not in text


def test_slot_search_has_a_ceiling(clinic):
    today = timezone.localdate()
    with pytest.raises(ToolError):
        _run(_ctx(clinic), "horarios_livres", de=today.isoformat(), ate=(today + timedelta(days=40)).isoformat())


def test_block_lists_affected_sessions_and_does_not_create(clinic):
    session = _session(clinic, days=5, status=Appointment.Status.CONFIRMED)
    first = timezone.localdate() + timedelta(days=4)
    last = first + timedelta(days=3)
    ctx = _ctx(clinic)
    _run(ctx, "propor_bloqueio", de=first.isoformat(), ate=last.isoformat(), motivo="ferias")
    [action] = ctx.actions
    assert action["payload"]["reason"] == "vacation" and action["payload"]["confirm_conflicts"] is True
    assert action["payload"]["therapist"] == clinic["therapist"].pk
    assert any(line.startswith("Atenção: 1 sessão") and "[P1]" in line for line in action["summary"])
    assert not ScheduleBlock.objects.exists()
    session.refresh_from_db()
    assert session.status == Appointment.Status.CONFIRMED


@pytest.mark.parametrize(
    "args",
    [
        {"de": "2020-01-01"},
        {"de": "2030-01-10", "ate": "2030-01-01"},
        {"de": "2030-01-01", "ate": "2030-12-01"},
        {"de": "2030-01-01", "ate": "2030-01-03", "hora_inicio": "10:00", "hora_fim": "11:00"},
        {"de": "2030-01-01", "hora_inicio": "10:00"},
        {"de": "2030-01-01", "hora_inicio": "11:00", "hora_fim": "10:00"},
    ],
)
def test_block_refuses_bad_periods(clinic, args):
    ctx = _ctx(clinic)
    with pytest.raises(ToolError):
        _run(ctx, "propor_bloqueio", **args)
    assert ctx.actions == []


def test_therapist_cannot_block_a_colleague_and_team_names_do_not_leak(clinic, colleague):
    day = (timezone.localdate() + timedelta(days=10)).isoformat()
    own = _ctx(clinic)
    _run(own, "propor_bloqueio", de=day, profissional="Colega")
    assert own.actions[0]["payload"]["therapist"] == clinic["therapist"].pk

    owner = _ctx(clinic, "owner")
    _run(owner, "propor_bloqueio", de=day, profissional="Colega Ficticia")
    assert owner.actions[0]["payload"]["therapist"] == colleague.pk
    with pytest.raises(ToolError) as error:
        _run(_ctx(clinic, "owner"), "propor_bloqueio", de=day, profissional="Inexistente")
    assert colleague.full_name not in str(error.value)


def test_tools_need_the_agenda_source_and_permission(clinic):
    ctx = _ctx(clinic)
    assert NEW_TOOLS <= {tool.name for tool in tools_for(ctx)}
    ctx.sources = {"financeiro"}
    allowed = tools_for(ctx)
    assert not NEW_TOOLS & {tool.name for tool in allowed}
    assert "indisponível" in run_tool(ctx, "propor_bloqueio", {"de": "2030-01-01"}, allowed)
    ctx.sources = {"agenda"}
    ctx.membership.role = OrganizationMembership.Role.VIEWER
    assert not {"propor_desfecho_sessoes", "propor_bloqueio"} & {tool.name for tool in tools_for(ctx)}


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_card_shows_names_and_the_screen_routes_accept_the_payload(post, clinic):
    session = _session(clinic, days=-2)
    day = (timezone.localdate() + timedelta(days=20)).isoformat()
    post.side_effect = [
        _message(tool_calls=[("propor_desfecho_sessoes", {"todas_como": "realizada"}), ("propor_bloqueio", {"de": day})]),
        _message("Confira os cartões."),
    ]
    client = _client(clinic["therapist"], clinic["organization"])
    response = client.post(CHAT, {"task": "livre", "message": "registre e bloqueie", "sources": ["agenda"]}, format="json")
    outcome, block = response.data["actions"]
    assert outcome["payload"]["sessions"][0]["label"].startswith(clinic["patient"].full_name)
    # O que sai para o provedor continua só com o marcador.
    assert clinic["patient"].full_name not in json.dumps(post.call_args_list[1].kwargs["json"], ensure_ascii=False)

    assert client.post("/api/v1/scheduling/schedule-blocks/", block["payload"], format="json").status_code == 201
    assert client.post(f"/api/v1/scheduling/appointments/{session.pk}/complete/", {}, format="json").status_code == 200
    session.refresh_from_db()
    assert session.status == Appointment.Status.COMPLETED

    # O histórico guarda o que a pessoa marcou, não o que a Lia sugeriu, e só valores conhecidos.
    conversation = f"/api/v1/assistant/conversations/{response.data['conversation']['id']}/"
    url = f"{conversation}messages/{response.data['message_id']}/actions/{outcome['id']}/"
    client.post(url, {"status": "proposed", "result": {"outcomes": {str(session.pk): "<script>"}}}, format="json")
    assert client.get(conversation).data["messages"][-1]["actions"][0]["payload"]["sessions"][0]["outcome"] is None
    result = {"outcomes": {str(session.pk): "missed", "999": "completed"}}
    assert client.post(url, {"status": "done", "result": result}, format="json").status_code == 200
    saved = client.get(conversation).data["messages"][-1]["actions"][0]
    assert saved["payload"]["sessions"] == [
        {"id": session.pk, "label": outcome["payload"]["sessions"][0]["label"], "outcome": "missed", "registered": True}
    ]
