"""Resumo de anamnese com IA: mesma chave do rascunho, nada salvo (dados fictícios)."""

from unittest.mock import patch

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.assistant.models import AssistantConversation, AssistantUsage
from apps.assistant.services.anamnesis_summary import questionnaire
from apps.audit.models import AuditLog
from apps.forms.models import FormAnswer, FormField, FormSubmission, FormTemplate, TherapeuticForm

from .test_conversations import SETTINGS, _provider
from .test_evolution_draft import _client, _enable

pytestmark = pytest.mark.django_db

SUMMARY = "/api/v1/assistant/anamnesis-summary/"
TEXT = (
    "Motivo da procura:\n[P1] relata dificuldade para dormir.\n\n"
    "Histórico e contexto relatados:\nNão respondido no formulário.\n\n"
    "Rotina, saúde e hábitos relatados:\nNão respondido no formulário.\n\n"
    "O que espera da terapia:\nNão respondido no formulário."
)


def _answered(clinic, *, status=FormSubmission.Status.SUBMITTED, scale=False):
    therapist = clinic["therapist"]
    template = None
    if scale:
        template = FormTemplate.objects.create(name="Escala fictícia", scale_key="phq9", category="escalas")
    form = TherapeuticForm.objects.create(
        organization=clinic["organization"],
        owner=therapist,
        created_by=therapist,
        updated_by=therapist,
        name="Anamnese fictícia",
        source_template=template,
    )
    reason = FormField.objects.create(form=form, type="long_text", label="Motivo da procura", order=1)
    FormField.objects.create(form=form, type="long_text", label="Algo mais?", order=2)
    submission = FormSubmission.objects.create(
        organization=clinic["organization"],
        form=form,
        owner=therapist,
        patient=clinic["patient"],
        status=status,
        submitted_at=timezone.now(),
    )
    FormAnswer.objects.create(
        submission=submission,
        field=reason,
        value="Eu, Paciente Ficticia Zeta, durmo mal. Meu celular é 11 98765-4321.",
    )
    return submission


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_off_by_default(post, clinic):
    submission = _answered(clinic)
    response = _client(clinic, "therapist").post(SUMMARY, {"submission": submission.pk}, format="json")
    assert response.status_code == 403 and response.data["code"] == "CLINICAL_DRAFTS_DISABLED"
    post.assert_not_called()


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_summary_hides_names_lists_blanks_and_saves_nothing(post, clinic, django_capture_on_commit_callbacks):
    _enable(clinic)
    submission = _answered(clinic)
    post.return_value = _provider(TEXT)

    with django_capture_on_commit_callbacks(execute=True):
        response = _client(clinic, "therapist").post(SUMMARY, {"submission": submission.pk}, format="json")

    assert response.status_code == 200, response.content
    sent = str(post.call_args.kwargs["json"]["messages"])
    assert "Paciente Ficticia Zeta" not in sent and "98765-4321" not in sent
    assert "[P1]" in sent and "Não interprete" in sent and "Motivo da procura: " in sent
    assert response.data["summary"].startswith("Motivo da procura:\nPaciente relata")
    assert response.data["unanswered"] == ["Algo mais?"]
    assert response.data["review_required"] is True and response.data["redactions"] >= 2

    submission.refresh_from_db()
    assert submission.status == FormSubmission.Status.SUBMITTED
    assert AssistantConversation.objects.count() == 0
    log = AuditLog.objects.get(action="EXPORT")
    assert log.object_id == clinic["patient"].pk and "durmo" not in str(log.__dict__)
    assert AssistantUsage.objects.filter(feature="resumo_anamnese").count() == 1


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_scales_drafts_and_reception_are_refused(post, clinic):
    _enable(clinic)
    post.return_value = _provider(TEXT)
    scale = _answered(clinic, scale=True)
    assert _client(clinic, "therapist").post(SUMMARY, {"submission": scale.pk}, format="json").status_code == 400
    draft = _answered(clinic, status=FormSubmission.Status.DRAFT)
    assert _client(clinic, "therapist").post(SUMMARY, {"submission": draft.pk}, format="json").status_code == 404
    answered = _answered(clinic)
    assert _client(clinic, "reception").post(SUMMARY, {"submission": answered.pk}, format="json").status_code == 403
    assert _client(clinic, "therapist").post(SUMMARY, {"submission": "x"}, format="json").status_code == 404
    post.assert_not_called()


def test_questionnaire_keeps_order_and_lists_blank_questions():
    text, blank = questionnaire(
        [
            {"type": "heading", "label": "Sobre você", "value": None},
            {"type": "radio", "label": "Já fez terapia?", "value": "Sim"},
            {"type": "checkbox", "label": "Sintomas", "value": ["Sono", "Cansaço"]},
            {"type": "short_text", "label": "Medicação", "value": ""},
        ]
    )
    assert text == "## Sobre você\n- Já fez terapia?: Sim\n- Sintomas: Sono, Cansaço"
    assert blank == ["Medicação"]
