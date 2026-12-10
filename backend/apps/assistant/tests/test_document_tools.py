"""Lia e documentos: pendências sem expor dados, envio e modelo novo só por proposta."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.communications.models import Communication, PublicCommunicationActionToken
from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.documents.services import create_generated_document

from .test_tool_proposals import _ctx, _run, _template

pytestmark = pytest.mark.django_db


def _issued(clinic, title: str, *, completed: bool = True) -> GeneratedDocument:
    template = _template(clinic, f"Modelo {title}")
    document = create_generated_document(
        actor=clinic["therapist"], patient=clinic["patient"], template=template, title=title
    ).document
    if completed:
        GeneratedDocument.objects.filter(pk=document.pk).update(
            status=GeneratedDocument.Status.COMPLETED, pdf_file="ficticio.pdf", generated_at=timezone.now()
        )
        document.refresh_from_db()
    return document


def _share(clinic, document, *, used: bool = False, hours_ago: int = 0):
    token, _ = PublicCommunicationActionToken.issue(
        owner=clinic["therapist"],
        patient=clinic["patient"],
        document=document,
        purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS,
        ttl_hours=72,
    )
    PublicCommunicationActionToken.objects.filter(pk=token.pk).update(
        created_at=timezone.now() - timedelta(hours=hours_ago),
        used_at=timezone.now() if used else None,
    )


def test_pending_documents_are_grouped_and_never_show_the_name(clinic):
    _issued(clinic, "Declaração fictícia Rascunho", completed=False)
    _issued(clinic, "Declaração fictícia Parada")
    _share(clinic, _issued(clinic, "Recibo fictício Enviado"), hours_ago=100)
    _share(clinic, _issued(clinic, "Atestado fictício Baixado"), used=True)
    ctx = _ctx(clinic)

    reply = _run(ctx, "documentos_pendentes", {})

    assert "Rascunhos sem PDF: 1" in reply and "Declaração fictícia Rascunho" in reply
    assert "PDFs não enviados ao paciente: 1" in reply and "[P1] · Declaração fictícia Parada" in reply
    assert "Enviados e não baixados pelo paciente: 1" in reply and "link vencido" in reply
    assert "Atestado fictício Baixado" not in reply
    assert clinic["patient"].full_name not in reply
    assert ctx.actions == []


def test_pending_documents_empty(clinic):
    assert "Nenhum documento pendente" in _run(_ctx(clinic), "documentos_pendentes", {})


def test_send_is_only_a_proposal_and_needs_pdf_and_email(clinic):
    _issued(clinic, "Declaração fictícia sem PDF", completed=False)
    ctx = _ctx(clinic)
    assert "não tem documento com PDF" in _run(ctx, "propor_envio_documento", {"paciente": "P1"})

    document = _issued(clinic, "Declaração fictícia pronta")
    assert "não tem e-mail" in _run(ctx, "propor_envio_documento", {"paciente": "P1"})
    assert ctx.actions == []

    clinic["patient"].email = "ficticio@example.test"
    clinic["patient"].save(update_fields=["email"])
    reply = _run(ctx, "propor_envio_documento", {"paciente": "P1"})

    assert "Proposta criada" in reply
    [action] = ctx.actions
    assert action["kind"] == "enviar_documento"
    assert action["payload"] == {"patient_id": clinic["patient"].pk, "document_public_id": str(document.public_id)}
    assert not Communication.objects.exists()


def test_send_asks_which_document_when_there_are_several(clinic):
    clinic["patient"].email = "ficticio@example.test"
    clinic["patient"].save(update_fields=["email"])
    _issued(clinic, "Declaração fictícia escolar")
    recibo = _issued(clinic, "Recibo fictício de março")
    ctx = _ctx(clinic)

    assert "Pergunte qual" in _run(ctx, "propor_envio_documento", {"paciente": "P1", "documento": "fictíci"})
    _run(ctx, "propor_envio_documento", {"paciente": "P1", "documento": "recibo"})

    assert ctx.actions[-1]["payload"]["document_public_id"] == str(recibo.public_id)


def test_new_template_is_validated_and_never_saved(clinic):
    ctx = _ctx(clinic)
    content = (
        "# Contrato terapêutico\n\nEu, **{{paciente.nome_completo}}**, combino com {{profissional.nome}} "
        "que faltas sem aviso de [prazo] horas serão cobradas.\n\n{{documento.local_emissao}}, {{documento.data_emissao}}."
    )

    bad = _run(ctx, "propor_modelo_documento", {"nome": "Contrato", "tipo": "termo", "conteudo": "{{paciente.senha}}"})
    assert "Marcadores não reconhecidos" in bad and "{{paciente.cpf}}" in bad and ctx.actions == []

    reply = _run(
        ctx, "propor_modelo_documento", {"nome": "Contrato terapêutico", "tipo": "termo", "conteudo": content}
    )

    assert "Proposta criada" in reply
    [action] = ctx.actions
    assert action["kind"] == "criar_modelo_documento"
    assert action["payload"]["document_type"] == "consent"
    assert action["payload"]["category"] == "Termo de consentimento"
    assert action["payload"]["content"] == content
    assert any("Nada é salvo" in line for line in action["summary"])
    assert not DocumentTemplate.objects.filter(name="Contrato terapêutico").exists()


def test_reception_cannot_send_or_draft_documents(clinic):
    from apps.assistant.services.tools import tools_for

    available = {tool.name for tool in tools_for(_ctx(clinic, "reception"))}

    assert "propor_envio_documento" not in available
    assert "propor_modelo_documento" not in available
