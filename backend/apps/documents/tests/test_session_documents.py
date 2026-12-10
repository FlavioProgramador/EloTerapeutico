"""Documento emitido a partir de uma sessão da agenda (declaração de comparecimento)."""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.documents.services.placeholders import uses_session
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import User

URL = "/api/v1/documents/generated/"
SAO_PAULO = ZoneInfo("America/Sao_Paulo")


class SessionDocumentTests(APITestCase):
    def setUp(self):
        self.therapist = User.objects.create_user(
            email="sessao-doc@example.test",
            password="strong-password",
            full_name="Profissional Sessão",
            role=User.Role.THERAPIST,
        )
        self.patient = Patient.objects.create(full_name="Paciente Sessão Fictícia", therapist=self.therapist)
        self.other_patient = Patient.objects.create(full_name="Outra Paciente Fictícia", therapist=self.therapist)
        self.template = DocumentTemplate.objects.create(
            owner=self.therapist,
            name="Comparecimento",
            category="Declaração",
            document_type=DocumentTemplate.DocumentType.DECLARATION,
            content="**{{paciente.nome}}** compareceu em {{sessao.data}}, das {{sessao.horario}} ({{sessao.modalidade}}).",
            created_by=self.therapist,
            updated_by=self.therapist,
        )
        self.plain = DocumentTemplate.objects.create(
            owner=self.therapist,
            name="Simples",
            category="Declaração",
            document_type=DocumentTemplate.DocumentType.DECLARATION,
            content="Declaro que {{paciente.nome_completo}} está em acompanhamento.",
            created_by=self.therapist,
            updated_by=self.therapist,
        )
        self.client.force_authenticate(self.therapist)

    def _session(self, patient=None, *, status_value=Appointment.Status.COMPLETED, therapist=None):
        start = datetime(2026, 3, 3, 14, 0, tzinfo=SAO_PAULO)
        return Appointment.objects.create(
            patient=patient or self.patient,
            therapist=therapist or self.therapist,
            start_time=start,
            end_time=start + timedelta(minutes=50),
            session_value=150,
            status=status_value,
            modality=Appointment.Modality.ONLINE,
        )

    def _create(self, template, appointment=None, patient=None):
        payload = {"template_public_id": str(template.public_id), "patient_id": (patient or self.patient).pk}
        if appointment is not None:
            payload["appointment_id"] = appointment.pk
        return self.client.post(URL, payload, format="json")

    def test_session_fields_fill_the_document_and_link_it(self):
        session = self._session()

        response = self._create(self.template, session)

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        document = GeneratedDocument.objects.get(public_id=response.data["public_id"])
        self.assertEqual(document.appointment, session)
        self.assertIn("03/03/2026", document.rendered_content)
        self.assertIn("14h às 14h50", document.rendered_content)
        self.assertIn("(online)", document.rendered_content)
        row = next(r for r in self.client.get(URL).data["results"] if r["public_id"] == response.data["public_id"])
        self.assertEqual(row["appointment"], session.pk)

    def test_session_template_without_session_is_refused(self):
        response = self._create(self.template)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Emita pela sessão na agenda", str(response.data))
        self.assertFalse(GeneratedDocument.objects.exists())

    def test_plain_template_still_works_without_session(self):
        self.assertEqual(self._create(self.plain).status_code, status.HTTP_201_CREATED)

    def test_session_of_another_patient_is_refused(self):
        response = self._create(self.template, self._session(self.other_patient))

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Sessão não encontrada para este paciente", str(response.data))
        self.assertFalse(GeneratedDocument.objects.exists())

    def test_session_of_another_clinic_is_refused(self):
        outsider = User.objects.create_user(
            email="outra-clinica@example.test",
            password="strong-password",
            full_name="Outra Profissional",
            role=User.Role.THERAPIST,
        )
        foreign_patient = Patient.objects.create(full_name="Paciente de Fora", therapist=outsider)
        foreign_session = self._session(foreign_patient, therapist=outsider)

        response = self._create(self.template, foreign_session)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(GeneratedDocument.objects.exists())

    def test_session_not_completed_is_refused(self):
        session = self._session(status_value=Appointment.Status.SCHEDULED)

        response = self._create(self.template, session)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("realizada", str(response.data))

    def test_session_detection_looks_at_the_placeholders(self):
        self.assertTrue(uses_session("Em {{ sessao.data }}."))
        self.assertFalse(uses_session("Em {{documento.data_emissao}}.", ""))
        self.assertTrue(uses_session("", "", "Rodapé {{sessao.horario}}"))

    def test_minutes_and_local_time_are_formatted(self):
        start = timezone.make_aware(datetime(2026, 3, 3, 9, 30), SAO_PAULO)
        session = Appointment.objects.create(
            patient=self.patient,
            therapist=self.therapist,
            start_time=start,
            end_time=start + timedelta(minutes=45),
            session_value=150,
            status=Appointment.Status.COMPLETED,
        )

        response = self._create(self.template, session)

        document = GeneratedDocument.objects.get(public_id=response.data["public_id"])
        self.assertIn("9h30 às 10h15", document.rendered_content)

    def test_library_attendance_template_uses_the_session(self):
        library = DocumentTemplate.objects.get(owner=None, is_library_template=True, name="Declaração de Comparecimento")

        self.assertTrue(uses_session(library.content))
        self.assertNotIn("nesta data", library.content)

    def test_template_list_says_which_templates_need_a_session(self):
        rows = self.client.get("/api/v1/documents/templates/", {"status": "active"}).data["results"]

        flags = {row["name"]: row["uses_session"] for row in rows}
        self.assertEqual(flags, {"Comparecimento": True, "Simples": False})
