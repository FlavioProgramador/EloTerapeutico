"""Cobrança das sessões e pagamento recebido: propostas, permissões e isolamento."""

import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.assistant.services.context import PatientTokens
from apps.assistant.services.suggestions import build_suggestions
from apps.assistant.services.tools import TOOLS_BY_NAME, ToolContext, ToolError, tools_for
from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import User

from .test_conversations import CHAT, SETTINGS
from .test_tools import _client, _message

pytestmark = pytest.mark.django_db

ROLE = OrganizationMembership.Role


def _ctx(clinic, who="therapist"):
    membership = OrganizationMembership.objects.get(user=clinic[who], organization=clinic["organization"])
    return ToolContext(clinic[who], clinic["organization"], membership, PatientTokens(), {"financeiro"})


def _run(ctx, name, **args):
    return TOOLS_BY_NAME[name].run(ctx, args)


def _done(clinic, *, days=3, value="180.00", **extra):
    start = timezone.now() - timedelta(days=days)
    fields = {"organization": clinic["organization"], "therapist": clinic["therapist"], "patient": clinic["patient"], **extra}
    return Appointment.objects.create(
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal(value),
        status=Appointment.Status.COMPLETED,
        **fields,
    )


def _other(clinic, *, same_clinic):
    """Colega da mesma clínica, ou profissional de outra, com um paciente próprio."""

    user = User.objects.create_user(
        email="lia.colega@example.test", password="TestPassword123!", full_name="Colega Ficticia", role=User.Role.THERAPIST
    )
    organization = clinic["organization"]
    if not same_clinic:
        organization = Organization.objects.create(
            name="Outra", slug="outra-lia-fin", organization_type=Organization.Type.CLINIC, created_by=user
        )
    OrganizationMembership.objects.create(
        organization=organization, user=user, role=ROLE.THERAPIST, status=OrganizationMembership.Status.ACTIVE, is_default=True
    )
    patient = Patient.objects.create(organization=organization, therapist=user, full_name="Paciente De Outra Pessoa")
    return {"organization": organization, "therapist": user, "patient": patient}


def _charge(clinic):
    return FinancialTransaction.objects.get(patient=clinic["patient"])


def test_lists_and_groups_sessions_without_charge(clinic):
    first, second = _done(clinic, days=5), _done(clinic, days=3)
    ctx = _ctx(clinic)
    text = _run(ctx, "sessoes_sem_cobranca")
    assert "2, somando R$ 360,00" in text and clinic["patient"].full_name not in text
    before = FinancialTransaction.objects.count()
    _run(ctx, "propor_cobrancas_sessoes")
    [action] = ctx.actions
    assert action["payload"]["appointment_ids"] == [first.pk, second.pk]
    assert action["summary"][0] == "[P1]: 2 sessões, R$ 360,00"
    assert FinancialTransaction.objects.count() == before


def test_sessions_without_value_are_left_out_with_a_warning(clinic):
    priced = _done(clinic)
    _done(clinic, days=4, value="0")
    ctx = _ctx(clinic)
    _run(ctx, "propor_cobrancas_sessoes")
    assert ctx.actions[0]["payload"]["appointment_ids"] == [priced.pk]
    assert any(line.startswith("Atenção: 1 sessão") for line in ctx.actions[0]["summary"])


@pytest.mark.parametrize("same_clinic", [True, False])
def test_sessions_and_charges_of_others_are_out_of_reach(clinic, same_clinic):
    other = _other(clinic, same_clinic=same_clinic)
    session = _done(clinic, **other)
    charge = FinancialTransaction.objects.create(
        organization=other["organization"],
        therapist=other["therapist"],
        patient=other["patient"],
        transaction_type="income",
        amount=Decimal("90.00"),
        payment_status="pending",
        due_date=timezone.localdate(),
    )
    ctx = _ctx(clinic)
    assert "Nenhuma" in _run(ctx, "sessoes_sem_cobranca")
    with pytest.raises(ToolError):
        _run(ctx, "propor_cobrancas_sessoes", sessoes=[session.pk])
    with pytest.raises(ToolError):
        _run(ctx, "propor_pagamento", cobranca_id=charge.pk, forma="pix")
    assert ctx.actions == []


def test_payment_can_be_partial_and_backdated(clinic):
    charge = _charge(clinic)
    yesterday = timezone.localdate() - timedelta(days=1)
    ctx = _ctx(clinic)
    _run(ctx, "propor_pagamento", cobranca_id=charge.pk, forma="dinheiro", valor=50, data=yesterday.isoformat())
    [action] = ctx.actions
    assert action["target"] == charge.pk
    assert action["payload"]["payment_method"] == "cash" and action["payload"]["amount"] == "50.00"
    assert action["payload"]["paid_at"].startswith(yesterday.isoformat())
    assert any("continua faltando R$ 100,00" in line for line in action["summary"])
    charge.refresh_from_db()
    assert charge.payment_status == "pending"


@pytest.mark.parametrize(
    "args",
    [
        {"forma": ""},
        {"forma": "pix", "valor": 9999},
        {"forma": "pix", "data": "2999-01-01"},
        {"forma": "pix", "cobranca_id": "abc"},
    ],
)
def test_payment_refuses_bad_input(clinic, args):
    ctx = _ctx(clinic)
    with pytest.raises(ToolError):
        _run(ctx, "propor_pagamento", **{"cobranca_id": _charge(clinic).pk, **args})
    assert ctx.actions == []


def test_paid_charge_cannot_be_paid_again(clinic):
    charge = _charge(clinic)
    charge.payment_status, charge.paid_amount = "paid", charge.amount
    charge.save()
    with pytest.raises(ToolError):
        _run(_ctx(clinic), "propor_pagamento", cobranca_id=charge.pk, forma="pix")


def test_roles_and_source_decide_who_gets_the_tools(clinic):
    tools = {"sessoes_sem_cobranca", "propor_cobrancas_sessoes", "propor_pagamento"}
    ctx = _ctx(clinic)
    assert tools <= {tool.name for tool in tools_for(ctx)}
    ctx.sources = {"agenda"}
    assert not tools & {tool.name for tool in tools_for(ctx)}
    reception = _ctx(clinic, "reception")
    assert not tools & {tool.name for tool in tools_for(reception)}


def test_unbilled_suggestion_follows_the_finance_scope(clinic):
    _done(clinic)
    now = timezone.localtime()
    found = {item["key"]: item for item in build_suggestions(_ctx(clinic), now)}
    assert found["unbilled"]["title"] == "1 sessão realizada sem cobrança, R$ 180,00 no total"
    assert "unbilled" not in {item["key"] for item in build_suggestions(_ctx(clinic, "reception"), now)}


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_the_screen_routes_accept_both_payloads(post, clinic):
    session, charge = _done(clinic), _charge(clinic)
    post.side_effect = [
        _message(
            tool_calls=[
                ("propor_cobrancas_sessoes", {"sessoes": [session.pk]}),
                ("propor_pagamento", {"cobranca_id": charge.pk, "forma": "pix"}),
            ]
        ),
        _message("Confira os cartões."),
    ]
    client = _client(clinic["therapist"], clinic["organization"])
    response = client.post(CHAT, {"task": "livre", "message": "cobre e receba", "sources": ["financeiro"]}, format="json")
    bill, payment = response.data["actions"]
    assert bill["summary"][0].startswith(clinic["patient"].full_name)
    assert clinic["patient"].full_name not in json.dumps(post.call_args_list[1].kwargs["json"], ensure_ascii=False)

    created = client.post("/api/v1/finances/generate-monthly-charges/", bill["payload"], format="json")
    assert created.status_code == 201 and created.data["created_count"] == 1
    paid = client.patch(f"/api/v1/finances/{payment['target']}/pay/", payment["payload"], format="json")
    assert paid.status_code == 200, paid.content
    charge.refresh_from_db()
    assert charge.payment_status == "paid"
