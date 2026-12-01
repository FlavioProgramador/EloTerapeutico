from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.finances.models import FinancialTransaction
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import User


@pytest.fixture
def billing_context(db):
    user = User.objects.create_user(
        email="financeiro-cobranca@example.com",
        full_name="Profissional Cobrança",
        password="safe-test-password",
        role=User.Role.THERAPIST,
        crp_number="06/222222",
    )
    patient = Patient.objects.create(
        therapist=user,
        full_name="Paciente Fictício",
        cpf="529.982.247-25",
        birth_date=date(1990, 1, 1),
        gender="N",
        email="paciente-cobranca@example.com",
        phone="21999999999",
        status=Patient.Status.ACTIVE,
    )
    start = timezone.now() - timedelta(days=1)
    appointment = Appointment.objects.create(
        therapist=user,
        patient=patient,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        status=Appointment.Status.COMPLETED,
        session_value=Decimal("180.00"),
    )
    client = APIClient()
    client.force_authenticate(user)
    return client, appointment


@pytest.mark.django_db
def test_batch_billing_is_idempotent(billing_context):
    client, appointment = billing_context
    payload = {"appointment_ids": [appointment.pk], "due_date": "2026-07-15"}

    first = client.post("/api/v1/finances/generate-monthly-charges/", payload, format="json")
    second = client.post("/api/v1/finances/generate-monthly-charges/", payload, format="json")

    assert first.status_code == 201
    assert first.data["created_count"] == 1
    assert second.status_code == 201
    assert second.data["created_count"] == 0
    assert second.data["skipped"] == [appointment.pk]
    assert FinancialTransaction.objects.filter(appointment=appointment).count() == 1


@pytest.mark.django_db
def test_batch_billing_rejects_unknown_appointment(billing_context):
    client, _ = billing_context
    response = client.post(
        "/api/v1/finances/generate-monthly-charges/",
        {"appointment_ids": [999999], "due_date": "2026-07-15"},
        format="json",
    )
    assert response.status_code == 400


@pytest.mark.django_db
def test_charge_uses_patient_reference_value_link_and_notes(billing_context):
    client, appointment = billing_context
    appointment.patient.session_value = Decimal("220.00")
    appointment.patient.save(update_fields=["session_value"])

    response = client.post(
        "/api/v1/finances/generate-monthly-charges/",
        {
            "appointment_ids": [appointment.pk],
            "due_date": "2026-07-15",
            "value_source": "patient",
            "payment_link": "https://pagamento.example.test/abc",
            "notes": "Referente a julho",
        },
        format="json",
    )

    assert response.status_code == 201
    charge = FinancialTransaction.objects.get(appointment=appointment)
    assert charge.amount == Decimal("220.00")
    assert charge.payment_link == "https://pagamento.example.test/abc"
    assert charge.description.endswith("Referente a julho")


@pytest.mark.django_db
def test_charge_by_patient_value_requires_value_on_record(billing_context):
    client, appointment = billing_context
    response = client.post(
        "/api/v1/finances/generate-monthly-charges/",
        {"appointment_ids": [appointment.pk], "due_date": "2026-07-15", "value_source": "patient"},
        format="json",
    )
    assert response.status_code == 400
    assert not FinancialTransaction.objects.filter(appointment=appointment).exists()


@pytest.mark.django_db
def test_completed_sessions_are_listed_as_unbilled(billing_context):
    client, appointment = billing_context
    response = client.get("/api/v1/finances/unbilled-appointments/")
    assert response.status_code == 200
    assert [item["id"] for item in response.data] == [appointment.pk]

    client.post(
        "/api/v1/finances/generate-monthly-charges/",
        {"appointment_ids": [appointment.pk], "due_date": "2026-07-15"},
        format="json",
    )
    assert client.get("/api/v1/finances/unbilled-appointments/").data == []


@pytest.mark.django_db
def test_patient_list_exposes_reference_session_value(billing_context):
    client, appointment = billing_context
    appointment.patient.session_value = Decimal("220.00")
    appointment.patient.save(update_fields=["session_value"])
    response = client.get("/api/v1/patients/")
    assert response.status_code == 200
    row = next(item for item in response.data["results"] if item["id"] == appointment.patient_id)
    assert row["session_value"] == "220.00"
