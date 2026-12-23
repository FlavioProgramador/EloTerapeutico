from datetime import timedelta
from unittest.mock import patch

from django.core.files.storage import default_storage
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.communications.models import Communication, PublicCommunicationActionToken
from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.patients.models import Patient
from apps.users.models import User

URL = "/api/v1/documents/generated/"


@override_settings(MEDIA_ROOT="/tmp/elo-terapeutico-document-delivery-tests")
class DocumentDeliveryTests(APITestCase):
    def setUp(self):
        self.therapist = User.objects.create_user(
            email="entrega@example.test",
            password="strong-password",
            full_name="Profissional Entrega",
            email_verified_at=timezone.now(),
            role=User.Role.THERAPIST,
        )
        self.patient = Patient.objects.create(
            full_name="Paciente Ficticio",
            email="paciente.ficticio@example.test",
            therapist=self.therapist,
        )
        self.template = DocumentTemplate.objects.create(
            owner=self.therapist,
            name="Declaração de teste",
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

    def _listed(self, public_id: str) -> dict:
        rows = self.client.get(URL).data["results"]
        return next(row for row in rows if row["public_id"] == public_id)

    def test_send_email_creates_message_and_marks_as_shared(self):
        public_id = self._completed()
        self.assertIsNone(self._listed(public_id)["shared_at"])

        response = self.client.post(f"{URL}{public_id}/send-email/")

        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED, response.data)
        message = Communication.objects.get(document__public_id=public_id)
        self.assertEqual(message.category, Communication.Category.DOCUMENT_AVAILABLE)
        self.assertEqual(message.patient, self.patient)
        self.assertIn("/comunicacoes/acao/", message.body)
        row = self._listed(public_id)
        self.assertIsNotNone(row["shared_at"])
        self.assertIsNone(row["downloaded_at"])
        self.assertFalse(row["link_expired"])

    def test_repeated_click_does_not_send_twice(self):
        public_id = self._completed()
        self.client.post(f"{URL}{public_id}/send-email/")
        self.client.post(f"{URL}{public_id}/send-email/")
        self.assertEqual(Communication.objects.filter(document__public_id=public_id).count(), 1)

    def test_patient_without_email_suggests_copying_the_link(self):
        self.patient.email = ""
        self.patient.save(update_fields=["email"])
        public_id = self._completed()

        response = self.client.post(f"{URL}{public_id}/send-email/")

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertIn("Copie o link", response.data["detail"])
        self.assertFalse(Communication.objects.filter(document__public_id=public_id).exists())

    def test_draft_cannot_be_sent(self):
        public_id = self._draft()
        for action in ("send-email", "share-link"):
            response = self.client.post(f"{URL}{public_id}/{action}/")
            self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
            self.assertIn("Gere o PDF", response.data["detail"])

    def test_share_link_and_patient_download_are_tracked(self):
        public_id = self._completed()

        response = self.client.post(f"{URL}{public_id}/share-link/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["hours"], 72)
        raw = response.data["url"].rsplit("/comunicacoes/acao/", 1)[1]
        self.client.force_authenticate(None)
        download = self.client.get(f"/api/v1/public/communications/actions/{raw}/document-download/")
        self.assertEqual(download.status_code, status.HTTP_200_OK)
        b"".join(download.streaming_content)
        download.close()  # libera o arquivo (no Windows, o PDF aberto não pode ser apagado)
        self.client.force_authenticate(self.therapist)
        self.assertIsNotNone(self._listed(public_id)["downloaded_at"])

    def _public_link(self, public_id: str) -> str:
        response = self.client.post(f"{URL}{public_id}/share-link/")
        return response.data["url"].rsplit("/comunicacoes/acao/", 1)[1]

    def _download(self, raw: str):
        self.client.force_authenticate(None)
        response = self.client.get(f"/api/v1/public/communications/actions/{raw}/document-download/")
        if response.status_code == status.HTTP_200_OK:
            b"".join(response.streaming_content)
            response.close()  # libera o arquivo (no Windows, o PDF aberto não pode ser apagado)
        self.client.force_authenticate(self.therapist)
        return response

    def test_link_downloads_again_and_keeps_the_first_download_date(self):
        public_id = self._completed()
        raw = self._public_link(public_id)

        self.assertEqual(self._download(raw).status_code, status.HTTP_200_OK)
        first = self._listed(public_id)["downloaded_at"]
        self.assertEqual(self._download(raw).status_code, status.HTTP_200_OK)

        self.assertEqual(self._listed(public_id)["downloaded_at"], first)
        self.client.force_authenticate(None)
        page = self.client.get(f"/api/v1/public/communications/actions/{raw}/")
        self.assertEqual(page.status_code, status.HTTP_200_OK)
        self.assertEqual(page.data["document"]["name"], GeneratedDocument.objects.get(public_id=public_id).title)

    def test_link_stops_after_the_download_limit(self):
        from apps.communications.services.public_actions import DOCUMENT_MAX_DOWNLOADS

        public_id = self._completed()
        raw = self._public_link(public_id)
        token = PublicCommunicationActionToken.objects.get(document__public_id=public_id)
        PublicCommunicationActionToken.objects.filter(pk=token.pk).update(
            metadata={"downloads": DOCUMENT_MAX_DOWNLOADS - 1}
        )

        self.assertEqual(self._download(raw).status_code, status.HTTP_200_OK)
        self.assertEqual(self._download(raw).status_code, status.HTTP_404_NOT_FOUND)
        self.client.force_authenticate(None)
        self.assertEqual(
            self.client.get(f"/api/v1/public/communications/actions/{raw}/").status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_archived_document_link_stops_and_is_not_counted(self):
        public_id = self._completed()
        raw = self._public_link(public_id)
        self.client.post(f"{URL}{public_id}/archive/")

        self.assertEqual(self._download(raw).status_code, status.HTTP_404_NOT_FOUND)
        token = PublicCommunicationActionToken.objects.get(document__public_id=public_id)
        self.assertIsNone(token.used_at)

    def test_other_links_stay_single_use(self):
        token, raw = PublicCommunicationActionToken.issue(
            owner=self.therapist,
            patient=self.patient,
            purpose=PublicCommunicationActionToken.Purpose.ACKNOWLEDGE,
        )
        self.assertIsNotNone(PublicCommunicationActionToken.resolve(raw))
        PublicCommunicationActionToken.objects.filter(pk=token.pk).update(used_at=timezone.now())
        self.assertIsNone(PublicCommunicationActionToken.resolve(raw))

    def test_portal_opening_is_not_a_send_but_counts_as_download(self):
        public_id = self._completed()
        document = GeneratedDocument.objects.get(public_id=public_id)
        self.client.post(f"{URL}{public_id}/send-email/")
        sent_at = self._listed(public_id)["shared_at"]
        token, _ = PublicCommunicationActionToken.issue(
            owner=self.therapist,
            patient=self.patient,
            document=document,
            purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS,
            ttl_hours=1,
            metadata={"source": "patient_portal"},
        )
        PublicCommunicationActionToken.objects.filter(pk=token.pk).update(
            created_at=timezone.now() + timedelta(hours=1)
        )

        row = self._listed(public_id)
        self.assertEqual(row["shared_at"], sent_at)
        self.assertIsNone(row["downloaded_at"])

        PublicCommunicationActionToken.objects.filter(pk=token.pk).update(used_at=timezone.now())
        self.assertIsNotNone(self._listed(public_id)["downloaded_at"])

    def test_portal_only_document_stays_not_sent(self):
        public_id = self._completed()
        PublicCommunicationActionToken.issue(
            owner=self.therapist,
            patient=self.patient,
            document=GeneratedDocument.objects.get(public_id=public_id),
            purpose=PublicCommunicationActionToken.Purpose.DOCUMENT_ACCESS,
            ttl_hours=1,
            metadata={"source": "patient_portal"},
        )
        row = self._listed(public_id)
        self.assertIsNone(row["shared_at"])
        self.assertFalse(row["link_expired"])

    def test_other_therapist_cannot_send(self):
        public_id = self._completed()
        intruder = User.objects.create_user(
            email="intruso@example.test",
            password="strong-password",
            full_name="Outro Profissional",
            email_verified_at=timezone.now(),
            role=User.Role.THERAPIST,
        )
        self.client.force_authenticate(intruder)
        for action in ("send-email", "share-link"):
            response = self.client.post(f"{URL}{public_id}/{action}/")
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(Communication.objects.filter(document__public_id=public_id).exists())

    def _delivery(self, value: str) -> set[str]:
        response = self.client.get(URL, {"delivery": value})
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        return {row["public_id"] for row in response.data["results"]}

    def test_filter_by_delivery_state(self):
        draft = self._draft()
        not_sent = self._completed()
        waiting = self._completed()
        expired = self._completed()
        downloaded = self._completed()
        self.client.post(f"{URL}{waiting}/share-link/")
        self.client.post(f"{URL}{expired}/share-link/")
        PublicCommunicationActionToken.objects.filter(document__public_id=expired).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        self.assertEqual(self._download(self._public_link(downloaded)).status_code, status.HTTP_200_OK)

        self.assertEqual(self._delivery("not_sent"), {not_sent})
        self.assertEqual(self._delivery("waiting"), {waiting})
        self.assertEqual(self._delivery("expired"), {expired})
        self.assertEqual(self._delivery("downloaded"), {downloaded})
        self.assertNotIn(draft, self._delivery("not_sent"))
        self.assertEqual(self.client.get(URL, {"delivery": "qualquer"}).status_code, status.HTTP_400_BAD_REQUEST)
