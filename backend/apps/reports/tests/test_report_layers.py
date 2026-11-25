from datetime import date

from rest_framework import status
from rest_framework.test import APITestCase

from apps.patients.models import Patient
from apps.reports.selectors import patients_for_owner
from apps.reports.services.periods import resolve_period
from apps.users.models import User


class ReportLayerTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="report-owner@example.test",
            password="strong-password",
            full_name="Profissional Relatórios",
            role=User.Role.THERAPIST,
        )
        self.other_owner = User.objects.create_user(
            email="other-report-owner@example.test",
            password="strong-password",
            full_name="Outro Profissional",
            role=User.Role.THERAPIST,
        )
        self.patient = Patient.objects.create(full_name="Paciente do relatório", therapist=self.owner)
        Patient.objects.create(full_name="Paciente de outro tenant", therapist=self.other_owner)
        self.client.force_authenticate(self.owner)

    def test_patient_selector_does_not_leak_other_owner(self):
        self.assertQuerySetEqual(patients_for_owner(owner=self.owner), [self.patient])

    def test_custom_period_is_resolved_without_changing_contract(self):
        start, end = resolve_period({"start_date": "2026-01-01", "end_date": "2026-01-31"})
        self.assertEqual(start, date(2026, 1, 1))
        self.assertEqual(end, date(2026, 1, 31))

    def test_invalid_period_keeps_existing_api_error(self):
        response = self.client.get(
            "/api/v1/reports/patients/",
            {"start_date": "2026-02-01", "end_date": "2026-01-01"},
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.data,
            {"detail": "Periodo invalido. Confira a data inicial e a data final informadas."},
        )

    def test_invalid_export_type_keeps_existing_api_error(self):
        response = self.client.get("/api/v1/reports/export/", {"type": "unknown"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(response.data, {"detail": "Tipo de relatorio invalido."})

    def test_pdf_export_returns_real_pdf(self):
        from django.test import override_settings

        with override_settings(PDF_ALLOW_DUMMY_FALLBACK=True):
            response = self.client.get(
                "/api/v1/reports/export/", {"type": "patients", "format": "pdf"}
            )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertIn("relatorio-patients.pdf", response["Content-Disposition"])
        self.assertTrue(response.content.startswith(b"%PDF"))
        self.assertIn(b"/Type /Page", response.content)

    def test_pdf_export_reports_unavailable_engine(self):
        from unittest.mock import patch

        from django.test import override_settings

        from apps.core.pdf_engine import _FallbackHTML

        with override_settings(PDF_ALLOW_DUMMY_FALLBACK=False), patch(
            "apps.reports.views.exports.HTML", _FallbackHTML
        ):
            response = self.client.get(
                "/api/v1/reports/export/", {"type": "patients", "format": "pdf"}
            )
        self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)

    def test_pdf_html_escapes_values(self):
        from apps.reports.views.exports import ReportExportView

        markup = ReportExportView._pdf_html(
            "patients", ["Paciente"], [["<script>x</script>"]], {}
        )
        self.assertNotIn("<script>x", markup)
        self.assertIn("&lt;script&gt;", markup)

    def test_csv_export_with_format_query_is_not_404(self):
        response = self.client.get(
            "/api/v1/reports/export/", {"type": "patients", "format": "csv"}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("text/csv", response["Content-Type"])
