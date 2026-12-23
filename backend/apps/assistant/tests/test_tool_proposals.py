"""Propostas da Lia para documento de modelo e envio de formulário.

Como as demais, só montam o cartão: nada é criado até o terapeuta confirmar
na tela, que chama a rota normal de Documentos ou Formulários.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.assistant.services.context import PatientTokens
from apps.assistant.services.tools import ToolContext, run_tool, tools_for
from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.forms.models import FormSubmission, TherapeuticForm
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient

from .test_conversations import CHAT, SETTINGS
from .test_tools import ALL_SOURCES, _client, _message, _sent

pytestmark = pytest.mark.django_db


def _ctx(clinic, user_key="therapist") -> ToolContext:
    user = clinic[user_key]
    ctx = ToolContext(
        user=user,
        organization=clinic["organization"],
        membership=OrganizationMembership.objects.get(user=user, organization=clinic["organization"]),
        tokens=PatientTokens(),
        sources=set(ALL_SOURCES),
    )
    ctx.tokens.token(clinic["patient"].pk)  # vira P1
    return ctx


def _template(clinic, name: str, **extra) -> DocumentTemplate:
    therapist = clinic["therapist"]
    return DocumentTemplate.objects.create(
        organization=clinic["organization"],
        owner=therapist,
        created_by=therapist,
        updated_by=therapist,
        name=name,
        category="declaracao",
        document_type=DocumentTemplate.DocumentType.OTHER,
        **{"content": "# Declaração\nCompareceu {{paciente.nome}}.", **extra},
    )


def _form(clinic, name: str) -> TherapeuticForm:
    therapist = clinic["therapist"]
    return TherapeuticForm.objects.create(
        organization=clinic["organization"],
        owner=therapist,
        created_by=therapist,
        updated_by=therapist,
        name=name,
        status=TherapeuticForm.Status.ACTIVE,
    )


def _run(ctx, name, args):
    return run_tool(ctx, name, args, tools_for(ctx))


def test_document_proposal_picks_template_by_name_and_creates_nothing(clinic):
    template = _template(clinic, "Declaração de comparecimento fictícia")
    ctx = _ctx(clinic)

    reply = _run(ctx, "propor_documento", {"paciente": "P1", "modelo": "declaracao de comparecimento"})

    assert "Proposta criada" in reply
    [action] = ctx.actions
    assert action["kind"] == "documento" and action["status"] == "proposed"
    assert action["payload"] == {"template_public_id": str(template.public_id), "patient_id": clinic["patient"].pk}
    assert any("rascunho" in line for line in action["summary"])
    assert GeneratedDocument.objects.count() == 0


def test_document_proposal_refuses_template_that_needs_a_session(clinic):
    _template(clinic, "Comparecimento por sessão fictício", content="Compareceu em {{sessao.data}}.")
    ctx = _ctx(clinic)

    reply = _run(ctx, "propor_documento", {"paciente": "P1", "modelo": "comparecimento por sessao"})

    assert "usa a data da sessão" in reply and "Gerar documento" in reply
    assert ctx.actions == []


def test_document_proposal_lists_options_when_name_is_unknown_or_ambiguous(clinic):
    _template(clinic, "Declaração fictícia A")
    _template(clinic, "Declaração fictícia B")
    ctx = _ctx(clinic)

    unknown = _run(ctx, "propor_documento", {"paciente": "P1", "modelo": "contrato"})
    ambiguous = _run(ctx, "propor_documento", {"paciente": "P1", "modelo": "declaração"})

    assert "Nenhum modelo de documento" in unknown and "Declaração fictícia A" in unknown
    assert "Mais de um" in ambiguous
    assert ctx.actions == []


def test_document_proposal_ignores_archived_and_other_peoples_templates(clinic):
    _template(clinic, "Modelo arquivado fictício", status=DocumentTemplate.Status.ARCHIVED)
    owner = clinic["owner"]
    DocumentTemplate.objects.create(
        organization=clinic["organization"],
        owner=owner,
        created_by=owner,
        updated_by=owner,
        name="Modelo da dona fictício",
        category="declaracao",
        document_type=DocumentTemplate.DocumentType.OTHER,
        content="Texto",
    )
    ctx = _ctx(clinic)

    assert "Não há modelo de documento" in _run(ctx, "propor_documento", {"paciente": "P1", "modelo": "modelo"})


def test_form_proposal_by_email_needs_patient_email(clinic):
    form = _form(clinic, "Anamnese fictícia Zeta")
    ctx = _ctx(clinic)

    refused = _run(ctx, "propor_formulario", {"paciente": "P1", "formulario": "anamnese ficticia zeta"})
    assert "não tem e-mail" in refused and ctx.actions == []

    clinic["patient"].email = "zeta@example.test"
    clinic["patient"].save(update_fields=["email"])
    _run(ctx, "propor_formulario", {"paciente": "P1", "formulario": "anamnese ficticia zeta"})

    [action] = ctx.actions
    assert action["kind"] == "formulario"
    assert action["payload"] == {"patient_id": clinic["patient"].pk, "choice": {"form": form.pk}, "by_email": True}
    assert FormSubmission.objects.count() == 0


def test_form_proposal_by_link_works_without_email(clinic):
    form = _form(clinic, "Escala fictícia Zeta")
    ctx = _ctx(clinic)

    _run(ctx, "propor_formulario", {"paciente": "P1", "formulario": "Escala fictícia Zeta", "canal": "link"})

    [action] = ctx.actions
    assert action["payload"]["choice"] == {"form": form.pk}
    assert action["payload"]["by_email"] is False
    assert any("link" in line for line in action["summary"])


def test_new_proposals_follow_role_permissions(clinic):
    reception = {tool.name for tool in tools_for(_ctx(clinic, "reception"))}
    therapist = {tool.name for tool in tools_for(_ctx(clinic, "therapist"))}

    assert {"propor_documento", "propor_formulario"} <= therapist
    assert "propor_documento" not in reception


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_chat_returns_document_card_without_patient_name_to_provider(post, clinic):
    _template(clinic, "Declaração de comparecimento fictícia")
    post.side_effect = [
        _message(tool_calls=[("propor_documento", {"paciente": "P1", "modelo": "comparecimento"})]),
        _message("Preparei o rascunho da declaração. Confirme no cartão."),
    ]

    response = _client(clinic["therapist"], clinic["organization"]).post(
        CHAT,
        {"task": "livre", "message": "Faça a declaração de comparecimento da Paciente Ficticia Zeta", "sources": ALL_SOURCES},
        format="json",
    )

    assert response.status_code == 200, response.content
    [action] = response.data["actions"]
    assert action["kind"] == "documento"
    assert "Paciente Ficticia Zeta" not in str(_sent(post, 1)["messages"])
    assert GeneratedDocument.objects.count() == 0


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_reply_drops_history_note_copied_by_the_model(post, clinic):
    post.return_value = _message("Tudo certo.\n[Propostas desta resposta: Enviar formulário (confirmada)]")

    response = _client(clinic["therapist"], clinic["organization"]).post(
        CHAT, {"task": "livre", "message": "Obrigado", "sources": ALL_SOURCES}, format="json"
    )

    assert response.status_code == 200, response.content
    assert response.data["reply"] == "Tudo certo."


# ── Lembretes de pagamento ───────────────────────────────────────────────────


def _charge(clinic, patient, days_late: int, amount: str, **extra):
    return FinancialTransaction.objects.create(
        organization=clinic["organization"],
        therapist=patient.therapist,
        patient=patient,
        transaction_type="income",
        amount=Decimal(amount),
        due_date=timezone.localdate() - timedelta(days=days_late),
        **{"payment_status": "pending", **extra},
    )


def _run_reminders(ctx, **args):
    return run_tool(ctx, "propor_lembretes_pagamento", args, tools_for(ctx))


def test_every_overdue_patient_gets_one_reminder_with_the_total(clinic):
    zeta = clinic["patient"]  # já tem R$ 150,00 vencidos há 2 dias
    _charge(clinic, zeta, 10, "100.00", payment_status="partial", paid_amount=Decimal("40.00"))
    others = [
        Patient.objects.create(
            organization=clinic["organization"], therapist=clinic["therapist"], full_name=f"Paciente Ficticia {number}"
        )
        for number in range(8)
    ]
    for patient in others:
        _charge(clinic, patient, 5, "200.00")
    ctx = _ctx(clinic, "owner")

    output = _run_reminders(ctx)

    assert sorted(action["payload"]["patient_id"] for action in ctx.actions) == sorted([zeta.pk, *(p.pk for p in others)])
    assert "Lembretes preparados: 9" in output
    body = next(action for action in ctx.actions if action["payload"]["patient_id"] == zeta.pk)["payload"]["body"]
    assert "2 pagamentos" in body and "R$ 210,00" in body
    assert zeta.full_name not in output + body


def test_reminders_skip_paid_and_future_charges(clinic):
    FinancialTransaction.objects.all().delete()
    _charge(clinic, clinic["patient"], 5, "100.00", payment_status="paid", paid_amount=Decimal("100.00"))
    _charge(clinic, clinic["patient"], -5, "100.00")
    ctx = _ctx(clinic, "owner")

    assert "Nenhum paciente" in _run_reminders(ctx)
    assert ctx.actions == []


def test_therapist_only_reminds_own_patients(clinic):
    colleague = Patient.objects.create(
        organization=clinic["organization"], therapist=clinic["owner"], full_name="Paciente Ficticia do Colega"
    )
    _charge(clinic, colleague, 5, "100.00")
    ctx = _ctx(clinic, "therapist")

    _run_reminders(ctx)

    assert [action["payload"]["patient_id"] for action in ctx.actions] == [clinic["patient"].pk]


@pytest.mark.parametrize("blocked", ["source", "role"])
def test_reminders_need_access_to_finances(clinic, blocked):
    ctx = _ctx(clinic, "reception" if blocked == "role" else "owner")
    if blocked == "source":
        ctx.sources.discard("financeiro")

    _run_reminders(ctx)

    assert ctx.actions == []


def test_one_by_one_payment_messages_are_redirected_to_the_batch(clinic):
    other = Patient.objects.create(
        organization=clinic["organization"], therapist=clinic["therapist"], full_name="Paciente Ficticia Ômega"
    )
    _charge(clinic, other, 5, "200.00")
    ctx = _ctx(clinic, "owner")
    tools = tools_for(ctx)
    message = {"paciente": "P1", "texto": "Lembrete do pagamento em aberto.", "tipo": "pagamento"}
    run_tool(ctx, "propor_mensagem", message, tools)

    refused = run_tool(ctx, "propor_mensagem", {**message, "paciente": f"P{ctx.tokens.token(other.pk).strip('[]P')}"}, tools)
    assert "propor_lembretes_pagamento" in refused
    _run_reminders(ctx)

    # A avulsa sai: cada paciente fica com um lembrete só.
    assert sorted(action["payload"]["patient_id"] for action in ctx.actions) == sorted([clinic["patient"].pk, other.pk])
