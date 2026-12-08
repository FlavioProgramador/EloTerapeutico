"""Lia e formulários pendentes: consulta sem respostas e lembrete só por proposta."""

from __future__ import annotations

import pytest

from apps.communications.models import Communication
from apps.forms.models import FormField, FormSubmission
from apps.forms.services import patient_forms

from .test_tool_proposals import _ctx, _form, _run

pytestmark = pytest.mark.django_db


def _form_with_question(clinic, name: str):
    form = _form(clinic, name)
    FormField.objects.create(form=form, type="short_text", label="Pergunta fictícia", order=1)
    return form


def _sent(clinic, name: str) -> FormSubmission:
    form = _form_with_question(clinic, name)
    submission, _ = patient_forms.send_form(actor=clinic["therapist"], patient=clinic["patient"], form=form)
    patient_forms.issue_link(submission)
    return submission


def test_pending_list_shows_who_did_not_answer_and_never_answers(clinic):
    waiting = _sent(clinic, "Anamnese fictícia Ômega")
    answered = _sent(clinic, "Cadastro fictício Ômega")
    FormSubmission.objects.filter(pk=answered.pk).update(status=FormSubmission.Status.SUBMITTED)
    ctx = _ctx(clinic)

    reply = _run(ctx, "formularios_pendentes", {})

    assert "Formulários enviados sem resposta: 1" in reply
    assert f"[P1] · Anamnese fictícia Ômega (envio {waiting.pk})" in reply
    assert "link vale até" in reply and "sem e-mail no cadastro" in reply
    assert "Respostas novas esperando revisão do terapeuta (em Formulários): 1." in reply
    assert "Cadastro fictício Ômega" not in reply
    assert clinic["patient"].full_name not in reply
    assert ctx.actions == []


def test_pending_list_skips_drafts_never_sent(clinic):
    form = _form_with_question(clinic, "Rascunho fictício Ômega")
    patient_forms.send_form(actor=clinic["therapist"], patient=clinic["patient"], form=form)  # sem link emitido

    assert "Nenhum formulário enviado aguardando resposta" in _run(_ctx(clinic), "formularios_pendentes", {})


def test_reminder_is_only_a_proposal_and_needs_email(clinic):
    submission = _sent(clinic, "Anamnese fictícia Ômega")
    ctx = _ctx(clinic)

    refused = _run(ctx, "propor_lembrete_formulario", {"paciente": "P1"})
    assert "não tem e-mail" in refused and ctx.actions == []

    clinic["patient"].email = "omega@example.test"
    clinic["patient"].save(update_fields=["email"])
    _run(ctx, "propor_lembrete_formulario", {"paciente": "P1"})

    [action] = ctx.actions
    assert action["kind"] == "lembrete_formulario" and action["status"] == "proposed"
    assert action["payload"] == {"patient_id": clinic["patient"].pk, "submission_id": submission.pk}
    assert Communication.objects.count() == 0


def test_reminder_asks_which_form_when_several_are_pending(clinic):
    clinic["patient"].email = "omega@example.test"
    clinic["patient"].save(update_fields=["email"])
    _sent(clinic, "Anamnese fictícia Ômega")
    scale = _sent(clinic, "Escala fictícia Ômega")
    ctx = _ctx(clinic)

    assert "Diga qual formulário pendente" in _run(ctx, "propor_lembrete_formulario", {"paciente": "P1"})
    _run(ctx, "propor_lembrete_formulario", {"paciente": "P1", "formulario": "escala"})

    [action] = ctx.actions
    assert action["payload"]["submission_id"] == scale.pk


def test_reminder_refuses_patient_without_pending_forms(clinic):
    ctx = _ctx(clinic)
    assert "não tem formulário aguardando" in _run(ctx, "propor_lembrete_formulario", {"paciente": "P1"})


def test_pending_tools_follow_role_permissions(clinic):
    from apps.assistant.services.tools import tools_for

    therapist = {tool.name for tool in tools_for(_ctx(clinic, "therapist"))}
    assert {"formularios_pendentes", "propor_lembrete_formulario"} <= therapist
