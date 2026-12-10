"""Rascunho de evolução com IA: desligado por padrão, só o dono liga, nada salvo."""

from unittest.mock import patch

import pytest
from django.test import override_settings
from rest_framework.test import APIClient

from apps.assistant.models import AssistantConversation
from apps.audit.models import AuditLog
from apps.organizations.api.v1.serializers import OrganizationSettingsSerializer
from apps.organizations.models import Organization
from apps.patients.models import Patient
from apps.records.models import Evolution

from .test_conversations import SETTINGS, _provider

pytestmark = pytest.mark.django_db

SWITCH = "/api/v1/assistant/clinical-drafts/"
DRAFT = "/api/v1/assistant/evolution-draft/"
NOTES = (
    "Paciente Ficticia Zeta chegou ansiosa, falou do trabalho novo. "
    "Pediu para ligar no 11 98765-4321 se precisar remarcar. Combinamos registro de pensamentos."
)
DRAFT_TEXT = (
    "Relato e temas trazidos:\n[P1] relatou ansiedade com o trabalho novo.\n\n"
    "Intervenções e manejo:\nNão registrado nas anotações.\n\n"
    "Observações do terapeuta:\nNão registrado nas anotações.\n\n"
    "Encaminhamentos e próximos passos:\nCombinado registro de pensamentos."
)


def _client(clinic, role):
    client = APIClient()
    client.force_authenticate(clinic[role])
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    return client


def _enable(clinic):
    response = _client(clinic, "owner").patch(SWITCH, {"enabled": True}, format="json")
    assert response.status_code == 200, response.content
    assert response.data["enabled"] is True


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_off_by_default_and_nothing_leaves(post, clinic):
    state = _client(clinic, "therapist").get(SWITCH)
    assert state.data == {"enabled": False, "can_manage": False, "available": True}

    response = _client(clinic, "therapist").post(
        DRAFT, {"patient": clinic["patient"].pk, "notes": NOTES}, format="json"
    )

    assert response.status_code == 403
    assert response.data["code"] == "CLINICAL_DRAFTS_DISABLED"
    post.assert_not_called()


@override_settings(**SETTINGS)
def test_only_owner_switches_it(clinic, django_capture_on_commit_callbacks):
    therapist = _client(clinic, "therapist").patch(SWITCH, {"enabled": True}, format="json")
    assert therapist.status_code == 403
    # Nem pela rota geral de configurações da clínica.
    serializer = OrganizationSettingsSerializer(data={"ai_clinical_drafts_enabled": True}, partial=True)
    assert serializer.is_valid()
    assert "ai_clinical_drafts_enabled" not in serializer.validated_data

    with django_capture_on_commit_callbacks(execute=True):
        _enable(clinic)
    assert AuditLog.objects.filter(action="UPDATE", object_repr__contains="Rascunhos clínicos com IA").exists()
    assert _client(clinic, "owner").patch(SWITCH, {"enabled": "sim"}, format="json").status_code == 400


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_draft_hides_names_and_is_not_saved(post, clinic, django_capture_on_commit_callbacks):
    _enable(clinic)
    post.return_value = _provider(DRAFT_TEXT)

    with django_capture_on_commit_callbacks(execute=True):
        response = _client(clinic, "therapist").post(
            DRAFT, {"patient": clinic["patient"].pk, "notes": NOTES}, format="json"
        )

    assert response.status_code == 200, response.content
    sent = str(post.call_args.kwargs["json"]["messages"])
    assert "Paciente Ficticia Zeta" not in sent
    assert "98765-4321" not in sent
    assert "[P1]" in sent and "Não invente" in sent
    assert post.call_args.kwargs["json"]["temperature"] == 0.1

    assert response.data["review_required"] is True
    assert response.data["draft"].startswith("Relato e temas trazidos:\nPaciente relatou")
    assert response.data["other_patients"] is False
    assert response.data["redactions"] >= 2

    # Nada vira evolução nem histórico; a auditoria registra o envio sem o conteúdo.
    assert Evolution.objects.count() == 0
    assert AssistantConversation.objects.count() == 0
    log = AuditLog.objects.get(action="EXPORT")
    assert log.object_id == clinic["patient"].pk
    assert "ansiosa" not in str(log.__dict__) and "trabalho" not in str(log.__dict__)


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_who_and_what_can_be_drafted(post, clinic):
    _enable(clinic)
    post.return_value = _provider(DRAFT_TEXT)

    # A recepção não escreve em prontuário (e nem usa a Lia).
    assert (
        _client(clinic, "reception")
        .post(DRAFT, {"patient": clinic["patient"].pk, "notes": NOTES}, format="json")
        .status_code
        == 403
    )

    other = Organization.objects.create(name="Outra", slug="outra-rascunho", created_by=clinic["owner"])
    stranger = Patient.objects.create(
        organization=other, therapist=clinic["therapist"], full_name="Paciente Ficticia Fora"
    )
    assert (
        _client(clinic, "therapist").post(DRAFT, {"patient": stranger.pk, "notes": NOTES}, format="json").status_code
        == 404
    )

    short = _client(clinic, "therapist").post(DRAFT, {"patient": clinic["patient"].pk, "notes": "ok"}, format="json")
    assert short.status_code == 400
    post.assert_not_called()


def test_patient_marker_reads_naturally():
    from apps.assistant.services.evolution_draft import refer_to_patient

    text = "Relato:\n[P1] chegou cansada. Hoje [P1] falou do trabalho. [P1] combinou anotar o sono."
    assert refer_to_patient(text, "[P1]", "F") == (
        "Relato:\nA paciente chegou cansada. Hoje a paciente falou do trabalho. A paciente combinou anotar o sono."
    )
    assert refer_to_patient("Com [P1].", "[P1]", "M") == "Com o paciente."
    assert refer_to_patient("[P1] veio.", "[P1]", "N") == "Paciente veio."
