"""Envio em lote, reenvio do link vencido e os modelos novos da biblioteca."""

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.core.files.storage import default_storage
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.communications.models import Communication, PublicCommunicationActionToken
from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.documents.services.placeholders import format_money, session_context, uses_session
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import User

URL = "/api/v1/documents/generated/"
BATCH = f"{URL}send-email-batch/"
NEW_LIBRARY = {
    "Contrato Terapêutico",
    "Termo de Consentimento Livre e Esclarecido (TCLE)",
    "Recibo de Sessão",
    "Atestado sem Diagnóstico",
    "Termo de Autorização para Atendimento de Menor",
}


@override_settings(MEDIA_ROOT="/tmp/elo-terapeutico-document-batch-tests")
class DocumentBatchTests(APITestCase):
    def setUp(self):
        self.therapist = self._therapist("lote@example.test")
        self.patient = self._patient(self.therapist, "Paciente Fictícia Lote", "lote.paciente@example.test")
        self.template = DocumentTemplate.objects.create(
            owner=self.therapist,
            name="Declaração de teste em lote",
            category="Declaração",
            document_type=DocumentTemplate.DocumentType.DECLARATION,
            content="Declaro que {{paciente.nome_completo}} está em acompanhamento.",
            created_by=self.therapist,
            updated_by=self.therapist,
        )
        self.client.force_authenticate(self.therapist)

    def tearDown(self):
        for document in GeneratedDocument.objects.exclude(pdf_file=""):
            if document.pdf_file and default_storage.exists(document.pdf_file.name):
                default_storage.delete(document.pdf_file.name)

    @staticmethod
    def _therapist(email):
        return User.objects.create_user(
            email=email,
            password="strong-password",
            full_name="Profissional Lote",
            role=User.Role.THERAPIST,
            email_verified_at=timezone.now(),
        )

    @staticmethod
    def _patient(therapist, name, email=""):
        return Patient.objects.create(full_name=name, email=email, therapist=therapist)

    def _draft(self, patient=None) -> str:
        response = self.client.post(
            URL,
            {"template_public_id": str(self.template.public_id), "patient_id": (patient or self.patient).pk},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        return response.data["public_id"]

    @patch("apps.documents.services.pdf_generation.HTML")
    def _completed(self, html_mock, patient=None) -> str:
        html_mock.return_value.write_pdf.return_value = b"%PDF-safe-test"
        public_id = self._draft(patient)
        response = self.client.post(f"{URL}{public_id}/generate/", {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        return public_id

    def _delivery(self, value: str) -> set[str]:
        return {row["public_id"] for row in self.client.get(URL, {"delivery": value}).data["results"]}

    # --- Envio em lote -------------------------------------------------------------------

    def test_batch_sends_each_document_and_explains_the_rest(self):
        other = self._patient(self.therapist, "Paciente Fictícia Dois", "lote.dois@example.test")
        no_email = self._patient(self.therapist, "Paciente Fictícia Sem E-mail")
        first, second = self._completed(), self._completed(patient=other)
        without_email, draft = self._completed(patient=no_email), self._draft()
        missing = str(uuid4())

        response = self.client.post(
            BATCH, {"public_ids": [first, second, without_email, draft, missing]}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["sent"], [first, second])
        reasons = {item["public_id"]: item["reason"] for item in response.data["skipped"]}
        self.assertIn("Copie o link", reasons[without_email])
        self.assertIn("Gere o PDF", reasons[draft])
        self.assertEqual(reasons[missing], "Documento não encontrado.")
        self.assertEqual(
            set(Communication.objects.values_list("patient__full_name", flat=True)),
            {"Paciente Fictícia Lote", "Paciente Fictícia Dois"},
        )
        self.assertEqual(self._delivery("waiting"), {first, second})

    def test_batch_never_reaches_another_clinic(self):
        stranger = self._therapist("lote.outra@example.test")
        stranger_patient = self._patient(stranger, "Paciente Fictícia Externa", "externa@example.test")
        self.client.force_authenticate(stranger)
        self.template = DocumentTemplate.objects.create(
            owner=stranger,
            name="Declaração da outra clínica",
            category="Declaração",
            document_type=DocumentTemplate.DocumentType.DECLARATION,
            content="Declaro que {{paciente.nome_completo}} está em acompanhamento.",
            created_by=stranger,
            updated_by=stranger,
        )
        theirs = self._completed(patient=stranger_patient)
        self.client.force_authenticate(self.therapist)

        response = self.client.post(BATCH, {"public_ids": [theirs]}, format="json")

        self.assertEqual(response.data["sent"], [])
        self.assertEqual(response.data["skipped"][0]["reason"], "Documento não encontrado.")
        self.assertFalse(Communication.objects.exists())

    def test_batch_repeated_ids_are_sent_once(self):
        public_id = self._completed()

        response = self.client.post(BATCH, {"public_ids": [public_id, public_id]}, format="json")

        self.assertEqual(response.data["sent"], [public_id])
        self.assertEqual(Communication.objects.count(), 1)

    def test_batch_limits(self):
        self.assertEqual(self.client.post(BATCH, {"public_ids": []}, format="json").status_code, 400)
        too_many = [str(uuid4()) for _ in range(51)]
        response = self.client.post(BATCH, {"public_ids": too_many}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("no máximo 50", str(response.data))
        self.assertEqual(self.client.post(BATCH, {"public_ids": ["nao-e-uuid"]}, format="json").status_code, 400)

    def test_batch_requires_login(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.post(BATCH, {"public_ids": [str(uuid4())]}, format="json").status_code, 401)

    # --- Link vencido: aparece no filtro e sai dele ao reenviar --------------------------

    def test_resending_an_expired_link_takes_it_out_of_expired(self):
        public_id = self._completed()
        self.client.post(f"{URL}{public_id}/share-link/")
        PublicCommunicationActionToken.objects.filter(document__public_id=public_id).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        self.assertEqual(self._delivery("expired"), {public_id})

        response = self.client.post(BATCH, {"public_ids": [public_id]}, format="json")

        self.assertEqual(response.data["sent"], [public_id])
        self.assertEqual(self._delivery("expired"), set())
        self.assertEqual(self._delivery("waiting"), {public_id})


class LibraryTemplatesTests(APITestCase):
    def test_new_library_templates_are_active_and_editable_starting_points(self):
        library = DocumentTemplate.objects.filter(owner=None, is_library_template=True, name__in=NEW_LIBRARY)

        self.assertEqual(set(library.values_list("name", flat=True)), NEW_LIBRARY)
        self.assertTrue(all(item.status == DocumentTemplate.Status.ACTIVE for item in library))
        types = {item.name: item.document_type for item in library}
        self.assertEqual(types["Recibo de Sessão"], DocumentTemplate.DocumentType.RECEIPT)
        self.assertEqual(types["Atestado sem Diagnóstico"], DocumentTemplate.DocumentType.CERTIFICATE)
        self.assertEqual(types["Termo de Consentimento Livre e Esclarecido (TCLE)"], DocumentTemplate.DocumentType.CONSENT)

    def test_only_the_receipt_needs_a_session(self):
        library = {
            item.name: item.content
            for item in DocumentTemplate.objects.filter(owner=None, is_library_template=True, name__in=NEW_LIBRARY)
        }

        self.assertEqual({name for name, content in library.items() if uses_session(content)}, {"Recibo de Sessão"})
        self.assertIn("{{sessao.valor}}", library["Recibo de Sessão"])
        self.assertIn("{{paciente.responsavel_nome}}", library["Termo de Autorização para Atendimento de Menor"])
        self.assertIn("não informa diagnóstico", library["Atestado sem Diagnóstico"])

    def test_session_value_is_written_in_reais(self):
        self.assertEqual(format_money(Decimal("1234.5")), "R$ 1.234,50")
        self.assertEqual(format_money(Decimal("150")), "R$ 150,00")
        self.assertEqual(format_money(None), "")
        therapist = User.objects.create_user(
            email="valor@example.test", password="strong-password", full_name="Profissional Valor"
        )
        patient = Patient.objects.create(full_name="Paciente Fictícia Valor", therapist=therapist)
        start = timezone.now() - timedelta(days=1)
        appointment = Appointment.objects.create(
            patient=patient,
            therapist=therapist,
            start_time=start,
            end_time=start + timedelta(minutes=50),
            status=Appointment.Status.COMPLETED,
            session_value=Decimal("180.00"),
        )
        self.assertEqual(session_context(appointment)["sessao.valor"], "R$ 180,00")
        self.assertEqual(session_context(None)["sessao.valor"], "")
