"""A explicação de cada erro de domínio chega à tela; o detalhe interno fica no log."""

from __future__ import annotations

import logging
from datetime import timedelta
from unittest.mock import MagicMock, Mock, patch

import httpx
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone

from apps.billing.integrations.asaas.client import AsaasGateway
from apps.billing.models import Plan, PlanPrice
from apps.billing.services.checkout import CheckoutAlreadyPendingError, CheckoutBusinessError
from apps.billing.services.gateways.base import GatewayUnavailableError, GatewayValidationError
from apps.communications.integrations.providers.base import ProviderError, RetryableProviderError
from apps.communications.models import CommunicationChannelConfig
from apps.communications.services import ensure_default_channels
from apps.communications.tests.test_system_notifications import (
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.core.public_errors import DEFAULT_PUBLIC_MESSAGE, public_message
from apps.documents.exceptions import DocumentDomainError
from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.forms.exceptions import FinalizedSubmissionError, InvalidFormAnswerError
from apps.forms.models import FieldType, FormField, FormSubmission, TherapeuticForm
from apps.patients.exceptions import InvalidPatientState
from apps.patients.services.imports import PatientImportError
from apps.records.exceptions import InvalidClinicalTemplateAction
from apps.records.models.templates import ClinicalEvolutionTemplate
from apps.scheduling.exceptions import CompletedPackageSessionRemovalError
from apps.scheduling.models import Appointment, PackageSession, PatientPackage

INTERNAL_DETAIL = 'relation "users_user" does not exist at /srv/app/render.py'


class Clinic:
    def __init__(self):
        self.user = make_user("mensagens@example.test", "Ana Mensagens")
        self.organization = make_organization(self.user, "mensagens")
        self.patient = make_patient(self.organization, self.user)
        self.client = client_for(self.user, self.organization)

    def post(self, url, data=None):
        return self.client.post(url, data or {}, format="json")

    def document(self, status=GeneratedDocument.Status.DRAFT) -> str:
        template = DocumentTemplate.objects.create(
            organization=self.organization,
            owner=self.user,
            name="Declaração de teste",
            category="Declaração",
            document_type=DocumentTemplate.DocumentType.DECLARATION,
            content="Declaração fictícia.",
            created_by=self.user,
            updated_by=self.user,
        )
        created = self.post(
            "/api/v1/documents/generated/",
            {"template_public_id": str(template.public_id), "patient_id": self.patient.pk},
        )
        assert created.status_code == 201, created.data
        public_id = created.data["public_id"]
        GeneratedDocument.objects.filter(public_id=public_id).update(status=status)
        return f"/api/v1/documents/generated/{public_id}"

    def form(self) -> TherapeuticForm:
        form = TherapeuticForm.objects.create(
            organization=self.organization,
            owner=self.user,
            name="Formulário fictício",
            created_by=self.user,
            updated_by=self.user,
        )
        FormField.objects.create(form=form, type=FieldType.NUMBER, label="Nota", order=1)
        return form


@pytest.fixture
def clinic(db):
    return Clinic()


@pytest.mark.parametrize(
    "error_class",
    [
        CheckoutBusinessError,
        DocumentDomainError,
        FinalizedSubmissionError,
        InvalidClinicalTemplateAction,
        InvalidFormAnswerError,
        InvalidPatientState,
        PatientImportError,
        ProviderError,
        RetryableProviderError,
    ],
)
def test_domain_errors_declare_their_message_as_public(error_class):
    assert public_message(error_class("Motivo escrito para a pessoa.")) == "Motivo escrito para a pessoa."


def test_checkout_errors_keep_the_message_of_their_class():
    assert public_message(CheckoutAlreadyPendingError()) == "Já existe uma contratação aguardando pagamento."
    assert public_message(CheckoutBusinessError()) == "Não foi possível iniciar a contratação."


# --- Documentos ---


@pytest.mark.parametrize(
    ("method", "action", "status", "http_status", "message"),
    [
        ("post", "generate", "cancelled", 400, "Este documento não pode ser gerado no status atual."),
        ("post", "generate", "processing", 400, "Este documento já está sendo processado."),
        ("get", "download", "draft", 409, "O arquivo ainda não está disponível."),
        ("post", "cancel", "completed", 400, "Somente rascunhos ou documentos com falha podem ser cancelados."),
        ("post", "send-email", "draft", 409, "Gere o PDF antes de enviar o documento ao paciente."),
        ("post", "share-link", "draft", 409, "Gere o PDF antes de enviar o documento ao paciente."),
    ],
)
def test_document_actions_explain_the_refusal(clinic, method, action, status, http_status, message):
    url = clinic.document(status)
    response = getattr(clinic.client, method)(f"{url}/{action}/")
    assert response.status_code == http_status
    assert response.data["detail"] == message


def test_document_creation_and_edition_explain_the_refusal(clinic):
    url = clinic.document()
    reason = "Motivo escrito para a pessoa."
    serializer = "apps.documents.api.v1.serializers.generated_documents"
    template = DocumentTemplate.objects.get(organization=clinic.organization)
    with patch(f"{serializer}.create_generated_document", side_effect=DocumentDomainError(reason)):
        created = clinic.post(
            "/api/v1/documents/generated/",
            {"template_public_id": str(template.public_id), "patient_id": clinic.patient.pk},
        )
    with patch(f"{serializer}.update_document_draft", side_effect=DocumentDomainError(reason)):
        changed = clinic.client.patch(f"{url}/", {"title": "Outro título"}, format="json")
    assert (created.status_code, changed.status_code) == (400, 400)
    assert created.data["error"]["message"] == changed.data["error"]["message"] == reason


def test_template_copy_and_import_explain_the_refusal(clinic):
    clinic.document()
    mine = DocumentTemplate.objects.get(organization=clinic.organization)
    library = DocumentTemplate.objects.filter(is_library_template=True).first()
    reason = DocumentDomainError("Motivo escrito para a pessoa.")
    views = "apps.documents.api.v1.views.document_templates"
    with patch(f"{views}.duplicate_template", side_effect=reason):
        copied = clinic.post(f"/api/v1/documents/templates/{mine.public_id}/duplicate/")
    with patch(f"{views}.import_library_template", side_effect=reason):
        imported = clinic.post(f"/api/v1/documents/library/{library.public_id}/import/")
    for response in (copied, imported):
        assert response.status_code == 400
        assert response.data["detail"] == "Motivo escrito para a pessoa."


def test_pdf_failure_hides_the_cause_and_logs_its_type(clinic, caplog):
    url = clinic.document()
    with (
        patch(
            "apps.documents.services.pdf_generation.render_html_to_pdf",
            side_effect=RuntimeError(INTERNAL_DETAIL),
        ),
        caplog.at_level(logging.ERROR, logger="apps.documents"),
    ):
        response = clinic.post(f"{url}/generate/")
    assert response.status_code == 400
    assert response.data["detail"] == "Falha ao gerar o PDF do documento."
    assert "document_pdf_generation_failed type=RuntimeError" in caplog.text
    assert INTERNAL_DETAIL not in caplog.text


# --- Formulários ---


def test_form_answers_explain_the_refusal(clinic):
    form = clinic.form()
    field = form.fields.get()
    url = f"/api/v1/forms/{form.pk}/submissions/"
    payload = {"patient": clinic.patient.pk, "answers": [{"field": field.pk, "value": 7}]}

    refused = clinic.post(url, {**payload, "answers": [{"field": 999999, "value": 7}]})
    assert refused.status_code == 400
    assert "Campo inválido para este formulário." in str(refused.data)

    created = clinic.post(url, payload)
    assert created.status_code == 201, created.data
    detail = reverse("form-submission-detail", args=[created.data["id"]])
    for error in (
        InvalidFormAnswerError("Nota: informe um número."),
        FinalizedSubmissionError("Somente rascunhos podem ser alterados."),
    ):
        with patch("apps.forms.serializers.submissions.update_submission", side_effect=error):
            response = clinic.client.patch(detail, {"answers": []}, format="json")
        assert response.status_code == 400
        assert str(error) in str(response.data)


def test_finished_form_cannot_be_submitted_again(clinic):
    form = clinic.form()
    submission = FormSubmission.objects.create(
        organization=clinic.organization,
        form=form,
        owner=clinic.user,
        patient=clinic.patient,
        professional=clinic.user,
        status=FormSubmission.Status.SUBMITTED,
    )
    response = clinic.post(f"/api/v1/forms/submissions/{submission.pk}/submit/")
    assert response.status_code == 400
    assert response.data["detail"] == "Este formulário já foi finalizado."


# --- Pacientes, prontuário e agenda ---


def test_patient_state_changes_explain_the_refusal(clinic):
    active = clinic.post(reverse("patient-restore", args=[clinic.patient.pk]))
    assert active.status_code == 400
    assert active.data["detail"] == "Paciente já está ativo."

    with patch(
        "apps.patients.api.views.patient_viewset.deactivate_patient",
        side_effect=InvalidPatientState("Paciente já está desativado."),
    ):
        inactive = clinic.post(reverse("patient-deactivate", args=[clinic.patient.pk]))
    assert inactive.status_code == 400
    assert inactive.data["detail"] == "Paciente já está desativado."


@pytest.mark.parametrize(
    ("content", "message"),
    [
        (b"nome\nPaciente\n", "O CSV deve conter as colunas full_name, cpf e birth_date."),
        (b"full_name,cpf,birth_date\n", "O arquivo CSV não possui registros."),
        (b"full_name\n\xff\xfe\n", "Utilize um CSV codificado em UTF-8."),
    ],
)
def test_csv_import_explains_the_refusal(clinic, content, message):
    response = clinic.client.post(
        reverse("patient-import-csv"),
        {"file": SimpleUploadedFile("pacientes.csv", content, content_type="text/csv")},
        format="multipart",
    )
    assert response.status_code == 400
    assert response.data["detail"] == message


def test_unknown_template_action_is_explained(clinic):
    template = ClinicalEvolutionTemplate.objects.create(
        owner=clinic.user, name="Modelo fictício", category="evaluation", content="Texto fictício"
    )
    url = reverse("clinical-evolution-template-detail", args=[template.pk])
    response = clinic.post(url, {"action": "inexistente"})
    assert response.status_code == 400
    assert response.data["detail"] == "Ação inválida."


def test_completed_package_session_removal_is_explained(clinic):
    package = PatientPackage.objects.create(
        organization=clinic.organization,
        patient=clinic.patient,
        therapist=clinic.user,
        name="Pacote fictício",
        sessions_contracted=4,
        total_value=400,
        valid_from=timezone.localdate(),
    )
    start = timezone.now()
    session = PackageSession.objects.create(
        organization=clinic.organization,
        package=package,
        appointment=Appointment.objects.create(
            organization=clinic.organization,
            patient=clinic.patient,
            therapist=clinic.user,
            start_time=start,
            end_time=start + timedelta(minutes=50),
            session_value=100,
        ),
        scheduled_for=start,
        status=PackageSession.Status.COMPLETED,
    )
    reason = "Sessões realizadas não podem ser removidas."
    with patch(
        "apps.scheduling.api.views.operations.remove_package_session",
        side_effect=CompletedPackageSessionRemovalError(reason),
    ):
        response = clinic.client.delete(reverse("package-session-detail", args=[session.pk]))
    assert response.status_code == 409
    assert response.data["detail"] == reason


# --- Canais de comunicação ---


def _provider(**methods) -> Mock:
    provider = Mock(name="provedor")
    provider.configure_mock(**methods)
    return provider


def test_channel_test_shows_the_reason_written_by_the_provider(clinic):
    ensure_default_channels(clinic.user, organization=clinic.organization)
    reason = "O backend de e-mail não confirmou o envio."
    provider = _provider(**{"send_test.side_effect": RetryableProviderError(reason)})
    with (
        patch("apps.communications.views.channels.validate_channel_configuration", side_effect=lambda config: config),
        patch("apps.communications.views.channels.get_provider", return_value=provider),
    ):
        response = clinic.post("/api/v1/communications/channels/email/test/")
    assert response.status_code == 400
    assert response.data["error"]["message"] == reason
    config = CommunicationChannelConfig.objects.get(organization=clinic.organization, channel="email")
    assert config.last_error_message == reason
    assert config.last_error_code == "RetryableProviderError"


def test_connection_test_shows_the_reason_written_by_the_provider(clinic):
    ensure_default_channels(clinic.user, organization=clinic.organization)
    reason = "Não foi possível abrir a conexão de e-mail."
    with patch(
        "apps.communications.integrations.providers.email.EmailProvider._connection",
        return_value=_provider(**{"open.side_effect": OSError(INTERNAL_DETAIL)}),
    ):
        response = clinic.post("/api/v1/communications/channels/email/test-connection/")
    assert response.status_code == 400
    assert response.data["error"]["message"] == reason
    assert INTERNAL_DETAIL not in str(response.data)


def test_smtp_failure_never_shows_the_server_answer(clinic, caplog):
    """A causa desconhecida vira frase pronta na tela e só o tipo vai para o log."""

    from apps.communications.integrations.providers.email import SMTPEmailProvider

    provider = SMTPEmailProvider(
        config=Mock(
            metadata={"host": "smtp.example.test", "port": 587, "sender_email": "clinica@example.test"},
            get_credentials=lambda: {"username": "usuario-ficticio", "password": "valor-ficticio"},
        )
    )
    connection = _provider(**{"open.side_effect": ValueError(INTERNAL_DETAIL)})
    with (
        patch.object(SMTPEmailProvider, "_connection", return_value=connection),
        caplog.at_level(logging.WARNING, logger="apps.communications"),
        pytest.raises(RetryableProviderError) as raised,
    ):
        provider.validate_configuration(clinic.user)
    assert public_message(raised.value) == "Não foi possível autenticar no servidor SMTP."
    assert "email_connection_failed type=ValueError" in caplog.text
    assert INTERNAL_DETAIL not in caplog.text


# --- Cobrança ---


@pytest.mark.parametrize(
    ("status_code", "error_class"),
    [(404, GatewayValidationError), (503, GatewayUnavailableError)],
)
def test_gateway_log_names_the_operation_without_the_received_id(caplog, status_code, error_class):
    """O id da cobrança chega pelo webhook: não pode ir para o log."""

    request = httpx.Request("GET", "https://api-sandbox.asaas.com/v3/payments/pay_recebido")
    client = MagicMock()
    client.__enter__.return_value.request.return_value = httpx.Response(status_code, request=request, json={})
    with (
        patch("apps.billing.integrations.asaas.client.httpx.Client", return_value=client),
        patch("apps.billing.integrations.asaas.client.time.sleep"),
        caplog.at_level(logging.WARNING, logger="apps.billing"),
        pytest.raises(error_class),
    ):
        AsaasGateway().get_payment("pay_recebido")
    records = [item for item in caplog.records if item.name == "apps.billing.integrations.asaas.client"]
    assert {item.operation for item in records} == {"GET payments"}
    assert "pay_recebido" not in str([vars(item) for item in records])


@pytest.mark.parametrize("payment_id", ["pay_1\nlinha forjada", "pay_1\r\n", "../customers", "pay_1/x"])
def test_forged_gateway_ids_never_reach_the_request_or_the_log(caplog, payment_id):
    with (
        patch("apps.billing.integrations.asaas.client.httpx.Client") as client,
        caplog.at_level(logging.DEBUG, logger="apps.billing"),
        pytest.raises(GatewayValidationError),
    ):
        AsaasGateway().get_payment(payment_id)
    client.assert_not_called()
    assert not caplog.records


@pytest.fixture
def checkout(clinic):
    plan = Plan.objects.create(name="Plano fictício", slug="plano-mensagens", price=100)
    price = PlanPrice.objects.create(
        plan=plan,
        name="Mensal",
        slug="plano-mensagens-mensal",
        total_amount=100,
        billing_interval=PlanPrice.BillingInterval.MONTHLY,
        billing_model=PlanPrice.BillingModel.RECURRING,
    )

    def send(**extra):
        return clinic.post(
            "/api/v1/billing/checkout/create/",
            {
                "plan_price_id": price.pk,
                "billingType": "PIX",
                "cpfCnpj": "529.982.247-25",
                "dueDate": (timezone.localdate() + timedelta(days=1)).isoformat(),
                "installmentCount": 1,
                "idempotency_key": "mensagens-publicas-001",
                **extra,
            },
        )

    return send


def test_checkout_explains_the_business_refusal(checkout):
    with patch("apps.billing.api.v1.views.checkout.create_checkout_order", side_effect=CheckoutAlreadyPendingError()):
        response = checkout()
    assert response.status_code == 409
    assert response.data["detail"] == "Já existe uma contratação aguardando pagamento."
    assert response.data["error"]["code"] == "CHECKOUT_ALREADY_PENDING"


def test_checkout_without_customer_id_is_generic_for_the_user(checkout, caplog):
    """A resposta incompleta do gateway é assunto do suporte, não de quem está pagando."""

    gateway = Mock()
    gateway.create_customer.return_value = {}
    with (
        patch("apps.billing.services.orders.get_gateway", return_value=gateway),
        caplog.at_level(logging.WARNING, logger="apps.billing"),
    ):
        response = checkout()
    assert response.status_code == 400
    assert response.data["detail"] == "Não foi possível iniciar a contratação."
    assert "Gateway" not in str(response.data)
    assert "billing_gateway_customer_id_missing" in caplog.text


def test_default_message_is_used_when_the_reason_is_empty():
    assert public_message(ProviderError()) == DEFAULT_PUBLIC_MESSAGE
