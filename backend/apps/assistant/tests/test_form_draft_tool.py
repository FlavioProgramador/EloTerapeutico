"""Lia rascunha um formulário pela descrição: vira cartão, nunca formulário salvo."""

from __future__ import annotations

import pytest

from apps.forms.models import TherapeuticForm

from .test_tool_proposals import _ctx, _run

pytestmark = pytest.mark.django_db


def _questions():
    return [
        {"tipo": "titulo", "texto": "Sobre você"},
        {"tipo": "texto_longo", "texto": "O que te trouxe à terapia?", "obrigatoria": True},
        {"tipo": "escolha_unica", "texto": "Já fez terapia antes?", "opcoes": ["Sim", "Não", "Sim", " "]},
        {"tipo": "escala", "texto": "Como está seu sono?", "ajuda": "0 é muito ruim, 10 é ótimo"},
    ]


def test_draft_becomes_a_builder_payload_and_saves_nothing(clinic):
    ctx = _ctx(clinic)

    reply = _run(
        ctx,
        "propor_formulario_novo",
        {"nome": "Primeira conversa fictícia", "categoria": "anamnese", "perguntas": _questions()},
    )

    assert "Proposta criada" in reply
    [action] = ctx.actions
    assert action["kind"] == "criar_formulario"
    payload = action["payload"]
    assert payload["name"] == "Primeira conversa fictícia" and payload["category"] == "anamnese"
    types = [field["type"] for field in payload["fields"]]
    assert types == ["heading", "long_text", "radio", "scale"]
    assert payload["fields"][0]["required"] is False
    assert payload["fields"][1]["required"] is True
    assert payload["fields"][2]["config"] == {"options": ["Sim", "Não"]}
    assert payload["fields"][3]["config"] == {"min": 0, "max": 10, "step": 1}
    assert [field["order"] for field in payload["fields"]] == [1, 2, 3, 4]
    assert any("3 pergunta(s), 1 título(s)" in line for line in action["summary"])
    assert any("Nada é salvo" in line for line in action["summary"])
    assert TherapeuticForm.objects.count() == 0


def test_draft_rejects_bad_questions(clinic):
    ctx = _ctx(clinic)

    no_options = _run(
        ctx, "propor_formulario_novo", {"nome": "Teste fictício", "perguntas": [{"tipo": "lista", "texto": "Qual?"}]}
    )
    bad_type = _run(
        ctx, "propor_formulario_novo", {"nome": "Teste fictício", "perguntas": [{"tipo": "arquivo", "texto": "Envie"}]}
    )
    only_titles = _run(
        ctx, "propor_formulario_novo", {"nome": "Teste fictício", "perguntas": [{"tipo": "titulo", "texto": "Parte 1"}]}
    )
    unknown_category = _run(
        ctx,
        "propor_formulario_novo",
        {"nome": "Teste fictício", "categoria": "laudo", "perguntas": [{"tipo": "texto_curto", "texto": "Nome social"}]},
    )

    assert "duas opções" in no_options
    assert "Tipo de pergunta inválido" in bad_type
    assert "além dos títulos" in only_titles
    [action] = ctx.actions
    assert action["payload"]["category"] == "outro"


def test_draft_tool_needs_permission_to_manage_forms(clinic):
    from apps.assistant.services.tools import tools_for

    assert "propor_formulario_novo" in {tool.name for tool in tools_for(_ctx(clinic, "therapist"))}
    assert "propor_formulario_novo" not in {tool.name for tool in tools_for(_ctx(clinic, "reception"))}
