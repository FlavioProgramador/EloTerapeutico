"""Histórico da Lia e acesso aos dados do consultório."""

from datetime import timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch

import httpx
import pytest
from django.db import connection
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.assistant.models import AssistantConversation, AssistantMessage
from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db

CHAT = "/api/v1/assistant/chat/"
LIST = "/api/v1/assistant/conversations/"
SETTINGS = {
    "ASSISTANT_PROVIDER": "groq",
    "ASSISTANT_API_KEY": "test-key-not-real",
    "ASSISTANT_MODEL": "",
    "ASSISTANT_BASE_URL": "",
    "ASSISTANT_REQUIRE_PLAN_FEATURE": False,
    "BILLING_REQUIRE_SUBSCRIPTION": False,
}
ROLE = OrganizationMembership.Role


def _provider(content="Rascunho pronto."):
    response = MagicMock(spec=httpx.Response)
    response.status_code = 200
    response.json.return_value = {"choices": [{"message": {"content": content}}]}
    return response


def _user(email):
    return User.objects.create_user(email=email, password="TestPassword123!", full_name=email.split("@")[0], role=User.Role.THERAPIST)


@pytest.fixture
def clinic():
    owner = _user("lia.dono@example.test")
    organization = Organization.objects.create(
        name="Clinica Lia", slug="clinica-lia", organization_type=Organization.Type.CLINIC, created_by=owner
    )
    therapist = _user("lia.terapeuta@example.test")
    reception = _user("lia.recepcao@example.test")
    for user, role in ((owner, ROLE.OWNER), (therapist, ROLE.THERAPIST), (reception, ROLE.RECEPTIONIST)):
        OrganizationMembership.objects.create(
            organization=organization, user=user, role=role, status=OrganizationMembership.Status.ACTIVE, is_default=True
        )
    patient = Patient.objects.create(organization=organization, therapist=therapist, full_name="Paciente Ficticia Zeta")
    start = timezone.now() + timedelta(days=1)
    Appointment.objects.create(
        organization=organization,
        therapist=therapist,
        patient=patient,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
    )
    FinancialTransaction.objects.create(
        organization=organization,
        therapist=therapist,
        patient=patient,
        transaction_type="income",
        amount=Decimal("150.00"),
        payment_status="pending",
        due_date=timezone.localdate() - timedelta(days=2),
    )
    return {"organization": organization, "owner": owner, "therapist": therapist, "reception": reception, "patient": patient}


def _client(clinic, user):
    client = APIClient()
    client.force_authenticate(user)
    client.credentials(HTTP_X_ORGANIZATION_ID=str(clinic["organization"].pk))
    return client


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_data_sources_never_send_patient_names(post, clinic):
    post.return_value = _provider("Amanhã você atende [P1]. A cobrança de [P1] está vencida.")
    client = _client(clinic, clinic["therapist"])

    response = client.post(
        CHAT,
        {"task": "livre", "message": "Como está minha semana?", "sources": ["agenda", "financeiro", "pacientes"]},
        format="json",
    )

    assert response.status_code == 200, response.content
    sent = str(post.call_args.kwargs["json"]["messages"])
    assert "Paciente Ficticia Zeta" not in sent
    assert "[P1]" in sent and "AGENDA" in sent and "FINANCEIRO" in sent
    # Na tela o nome volta, porque o terapeuta tem acesso ao paciente.
    assert "Paciente Ficticia Zeta" in response.data["reply"]
    assert set(response.data["sources"]) == {"agenda", "financeiro", "pacientes"}

    conversation = AssistantConversation.objects.get(pk=response.data["conversation"]["id"])
    assert conversation.patient_refs == {"P1": clinic["patient"].pk}
    stored = list(conversation.messages.values_list("content", flat=True))
    assert all("Paciente Ficticia Zeta" not in text for text in stored)


@override_settings(**SETTINGS)
def test_messages_are_encrypted_at_rest(clinic):
    conversation = AssistantConversation.objects.create(
        owner=clinic["therapist"], organization=clinic["organization"], title="Titulo secreto"
    )
    AssistantMessage.objects.create(conversation=conversation, role="user", content="Texto secreto da conversa")
    with connection.cursor() as cursor:
        cursor.execute("SELECT content FROM assistant_assistantmessage")
        raw = cursor.fetchone()[0]
        cursor.execute("SELECT title FROM assistant_assistantconversation")
        raw_title = cursor.fetchone()[0]
    assert "secreto" not in raw and "secreto" not in raw_title


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_reception_cannot_use_finance_source(post, clinic):
    post.return_value = _provider()
    client = _client(clinic, clinic["reception"])

    # O cargo não usa a Lia: nada chega ao provedor.
    assert client.get("/api/v1/assistant/status/").data["sources"] == []
    response = client.post(CHAT, {"message": "Resumo", "sources": ["financeiro"]}, format="json")
    assert response.status_code == 403
    post.assert_not_called()

    # E, se um dia usar, as fontes continuam limitadas ao que o cargo vê.
    from apps.assistant.services.context import available_sources
    from apps.organizations.models import OrganizationMembership

    membership = OrganizationMembership.objects.get(user=clinic["reception"], organization=clinic["organization"])
    assert "financeiro" not in {item["key"] for item in available_sources(membership)}


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_history_continues_searches_and_is_private(post, clinic):
    post.return_value = _provider("Rascunho do contrato.")
    client = _client(clinic, clinic["therapist"])
    first = client.post(CHAT, {"task": "documento", "message": "Contrato terapêutico com regras de falta"}, format="json")
    conversation_id = first.data["conversation"]["id"]
    client.post(CHAT, {"message": "Deixe mais curto", "conversation_id": conversation_id}, format="json")

    sent = post.call_args.kwargs["json"]["messages"]
    assert [item["role"] for item in sent] == ["system", "user", "assistant", "user"]

    listing = client.get(LIST, {"q": "contrato terapeutico"}).data
    assert [item["id"] for item in listing] == [conversation_id]
    assert listing[0]["message_count"] == 4
    assert client.get(LIST, {"q": "nada a ver"}).data == []

    detail = client.get(f"{LIST}{conversation_id}/").data
    assert len(detail["messages"]) == 4

    other = _client(clinic, clinic["owner"])
    assert other.get(LIST).data == []
    assert other.get(f"{LIST}{conversation_id}/").status_code == 404
    assert other.delete(f"{LIST}{conversation_id}/").status_code == 404

    assert client.patch(f"{LIST}{conversation_id}/", {"title": "Contrato"}, format="json").status_code == 200
    assert client.delete(f"{LIST}{conversation_id}/").status_code == 204
    assert not AssistantConversation.objects.filter(pk=conversation_id).exists()


@override_settings(**SETTINGS)
@patch("apps.assistant.services.providers.httpx.post")
def test_cannot_continue_someone_elses_conversation(post, clinic):
    post.return_value = _provider()
    mine = _client(clinic, clinic["therapist"]).post(CHAT, {"message": "Oi"}, format="json")
    response = _client(clinic, clinic["owner"]).post(
        CHAT, {"message": "Oi", "conversation_id": mine.data["conversation"]["id"]}, format="json"
    )
    assert response.status_code == 400


@override_settings(**SETTINGS)
def test_all_sources_for_owner_and_reduced_set_for_reception(clinic):
    from apps.assistant.services.context import PatientTokens, available_sources, build_context

    owner_membership = OrganizationMembership.objects.get(user=clinic["owner"])
    keys = {item["key"] for item in available_sources(owner_membership)}
    assert keys == {"agenda", "financeiro", "pacientes", "relatorios", "documentos", "comunicacoes", "formularios"}

    tokens = PatientTokens()
    text, used = build_context(
        user=clinic["owner"],
        organization=clinic["organization"],
        membership=owner_membership,
        sources=sorted(keys),
        tokens=tokens,
    )
    assert set(used) == keys
    for heading in ("AGENDA", "FINANCEIRO", "PACIENTES", "RELATÓRIOS", "DOCUMENTOS", "COMUNICAÇÕES", "FORMULÁRIOS"):
        assert heading in text
    assert "Paciente Ficticia Zeta" not in text
    assert "[P1]" in text and "mês anterior" in text

    reception = OrganizationMembership.objects.get(user=clinic["reception"], organization=clinic["organization"])
    reception_keys = {item["key"] for item in available_sources(reception)}
    assert "financeiro" not in reception_keys and "relatorios" not in reception_keys
    _, used = build_context(
        user=clinic["reception"],
        organization=clinic["organization"],
        membership=reception,
        sources=sorted(keys),
        tokens=PatientTokens(),
    )
    assert set(used) == reception_keys


@override_settings(**SETTINGS)
def test_agenda_now_covers_thirty_days(clinic):
    from apps.assistant.services.context import PatientTokens, build_context

    start = timezone.now() + timedelta(days=20)
    Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
    )
    membership = OrganizationMembership.objects.get(user=clinic["therapist"])
    text, _ = build_context(
        user=clinic["therapist"],
        organization=clinic["organization"],
        membership=membership,
        sources=["agenda"],
        tokens=PatientTokens(),
    )
    assert f"{timezone.localtime(start):%d/%m}" in text
