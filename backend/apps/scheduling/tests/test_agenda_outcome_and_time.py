"""Sessões sem desfecho, cobrança ao marcar realizada, fuso horário e agendamentos simultâneos."""

import threading
import time
from datetime import UTC, date, datetime, timedelta
from datetime import time as clock
from decimal import Decimal
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.exceptions import ValidationError
from django.db import connection
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from apps.finances.models import FinancialTransaction
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, AppointmentRecurrence, Room
from apps.scheduling.services import appointments as appointment_services
from apps.scheduling.services.recurrences import generate_recurrence_appointments
from apps.users.models import User

AWAITING_URL = "/api/v1/scheduling/appointments/awaiting-outcome/"


def _user(email, name):
    return User.objects.create_user(
        email=email,
        password="SenhaForte123!",
        full_name=name,
        role=User.Role.THERAPIST,
        default_session_value=Decimal("150.00"),
    )


@pytest.fixture
def therapist(db):
    return _user("desfecho.terapeuta@example.test", "Terapeuta Desfecho")


@pytest.fixture
def patient(therapist):
    return Patient.objects.create(
        full_name="Paciente Fictícia Desfecho",
        therapist=therapist,
        status=Patient.Status.ACTIVE,
        is_active=True,
        session_value=Decimal("150.00"),
    )


@pytest.fixture
def client(therapist):
    api = APIClient()
    api.force_authenticate(therapist)
    return api


def _session(patient, therapist, start, *, status=Appointment.Status.SCHEDULED, minutes=50, **extra):
    return Appointment.objects.create(
        patient=patient,
        therapist=therapist,
        start_time=start,
        end_time=start + timedelta(minutes=minutes),
        status=status,
        session_value=Decimal("150.00"),
        **extra,
    )


# --- Sessões que passaram sem realizada nem falta ---------------------------------------


@pytest.mark.django_db
def test_awaiting_outcome_lists_only_ended_sessions_without_outcome(client, therapist, patient):
    now = timezone.now()
    yesterday = _session(patient, therapist, now - timedelta(days=1), status=Appointment.Status.CONFIRMED)
    two_hours_ago = _session(patient, therapist, now - timedelta(hours=2))
    for status in (Appointment.Status.COMPLETED, Appointment.Status.MISSED, Appointment.Status.CANCELLED):
        _session(patient, therapist, now - timedelta(days=2, hours=len(status)), status=status)
    _session(patient, therapist, now + timedelta(days=1))  # ainda vai acontecer
    _session(patient, therapist, now - timedelta(minutes=10))  # em andamento: termina daqui a 40 min
    _session(patient, therapist, now - timedelta(days=40))  # fora da janela de 30 dias

    response = client.get(AWAITING_URL)

    assert response.status_code == 200
    assert response.data["count"] == 2
    assert [item["id"] for item in response.data["results"]] == [yesterday.id, two_hours_ago.id]
    assert response.data["results"][0]["patient_name"] == "Paciente Fictícia Desfecho"


@pytest.mark.django_db
def test_awaiting_outcome_never_shows_another_clinic(client, therapist, patient):
    stranger = _user("desfecho.outra@example.test", "Outra Clínica")
    stranger_patient = Patient.objects.create(full_name="Paciente Fictícia Externa", therapist=stranger)
    _session(stranger_patient, stranger, timezone.now() - timedelta(hours=3))

    response = client.get(AWAITING_URL)

    assert response.status_code == 200
    assert response.data == {"count": 0, "results": []}


@pytest.mark.django_db
def test_awaiting_outcome_caps_the_list_but_keeps_the_total(client, therapist, patient):
    now = timezone.now()
    for index in range(23):
        _session(patient, therapist, now - timedelta(days=1, hours=index * 2))

    response = client.get(AWAITING_URL)

    assert response.data["count"] == 23
    assert len(response.data["results"]) == 20


@pytest.mark.django_db
def test_awaiting_outcome_requires_login(patient):
    assert APIClient().get(AWAITING_URL).status_code == 401


# --- Realizada direto de "agendada" também gera a cobrança --------------------------------


@pytest.mark.django_db
def test_completing_a_scheduled_session_creates_its_charge(client, therapist, patient):
    session = _session(patient, therapist, timezone.now() - timedelta(hours=2))

    response = client.post(reverse("appointment-complete", args=[session.id]))

    assert response.status_code == 200
    charges = FinancialTransaction.objects.filter(appointment=session, source=FinancialTransaction.Source.APPOINTMENT)
    assert charges.count() == 1
    assert charges.get().amount == Decimal("150.00")


@pytest.mark.django_db
def test_confirm_then_complete_keeps_a_single_charge(client, therapist, patient):
    session = _session(patient, therapist, timezone.now() - timedelta(hours=2))

    client.post(reverse("appointment-confirm", args=[session.id]))
    client.post(reverse("appointment-complete", args=[session.id]))

    assert FinancialTransaction.objects.filter(appointment=session).count() == 1


@pytest.mark.django_db
def test_marking_a_past_session_as_missed_leaves_the_list(client, therapist, patient):
    session = _session(patient, therapist, timezone.now() - timedelta(hours=2))

    assert client.post(reverse("appointment-mark-no-show", args=[session.id])).status_code == 200

    assert client.get(AWAITING_URL).data["count"] == 0


# --- Fuso horário -------------------------------------------------------------------------


def _weekly_rule(patient, therapist, *, starts_on, start_time, timezone_name, occurrences):
    return AppointmentRecurrence.objects.create(
        organization=patient.organization,
        patient=patient,
        therapist=therapist,
        frequency=AppointmentRecurrence.Frequency.WEEKLY,
        interval=1,
        starts_on=starts_on,
        max_occurrences=occurrences,
        start_time=start_time,
        duration_minutes=50,
        timezone_name=timezone_name,
        session_value=Decimal("150.00"),
    )


@pytest.mark.django_db
def test_weekly_series_keeps_the_local_hour_across_daylight_saving(therapist, patient):
    """Nova York entra no horário de verão em 14/03/2027: 10h local passa de 15h para 14h UTC."""

    rule = _weekly_rule(
        patient,
        therapist,
        starts_on=date(2027, 3, 7),
        start_time=clock(10, 0),
        timezone_name="America/New_York",
        occurrences=3,
    )

    created = sorted(generate_recurrence_appointments(rule), key=lambda item: item.start_time)

    local = ZoneInfo("America/New_York")
    assert [item.start_time.astimezone(local).hour for item in created] == [10, 10, 10]
    assert [item.start_time.astimezone(UTC).hour for item in created] == [15, 14, 14]
    assert {item.end_time - item.start_time for item in created} == {timedelta(minutes=50)}


@pytest.mark.django_db
def test_series_at_a_time_that_does_not_exist_moves_to_the_real_instant(therapist, patient):
    """2h30 de 14/03/2027 não existe em Nova York (o relógio pula de 2h para 3h)."""

    rule = _weekly_rule(
        patient,
        therapist,
        starts_on=date(2027, 3, 14),
        start_time=clock(2, 30),
        timezone_name="America/New_York",
        occurrences=1,
    )

    [session] = generate_recurrence_appointments(rule)

    assert session.start_time.astimezone(UTC) == datetime(2027, 3, 14, 7, 30, tzinfo=UTC)
    assert session.start_time.astimezone(ZoneInfo("America/New_York")).hour == 3
    assert session.end_time - session.start_time == timedelta(minutes=50)


@pytest.mark.django_db
def test_session_late_at_night_belongs_to_the_local_day(client, therapist, patient):
    """23h30 em São Paulo já é o dia seguinte em UTC; a lista de hoje usa o dia local."""

    local = ZoneInfo("America/Sao_Paulo")
    today = timezone.localdate()
    late_tonight = datetime.combine(today, clock(23, 30), tzinfo=local)
    after_midnight = datetime.combine(today + timedelta(days=1), clock(0, 30), tzinfo=local)
    tonight = _session(patient, therapist, late_tonight, minutes=20)
    _session(patient, therapist, after_midnight)

    response = client.get(reverse("appointment-today"))

    assert late_tonight.astimezone(UTC).date() != today
    assert [item["id"] for item in response.data] == [tonight.id]


# --- Dois agendamentos no mesmo horário, ao mesmo tempo (só PostgreSQL trava linhas) ------


def _same_clinic_therapist(patient):
    colleague = _user("desfecho.colega@example.test", "Colega Desfecho")
    OrganizationMembership.objects.create(
        organization=patient.organization,
        user=colleague,
        role=OrganizationMembership.Role.THERAPIST,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=False,
    )
    return colleague


def _race(bookings):
    """Roda as reservas em paralelo; a checagem de conflito demora de propósito para abrir a janela."""

    original = appointment_services._validate_locked_conflicts

    def slow_check(**kwargs):
        original(**kwargs)
        time.sleep(0.4)

    results: list[str] = []
    barrier = threading.Barrier(len(bookings))

    def run(data):
        try:
            barrier.wait()
            appointment_services.create_appointment(actor=data["therapist"], validated_data=dict(data))
            results.append("ok")
        except ValidationError:
            results.append("conflict")
        finally:
            connection.close()

    with patch.object(appointment_services, "_validate_locked_conflicts", slow_check):
        threads = [threading.Thread(target=run, args=(data,)) for data in bookings]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
    return sorted(results)


def _booking(patient, therapist, start, **extra):
    return {
        "organization": patient.organization,
        "patient": patient,
        "therapist": therapist,
        "start_time": start,
        "end_time": start + timedelta(minutes=50),
        "session_value": Decimal("150.00"),
        "modality": Appointment.Modality.IN_PERSON,
        **extra,
    }


postgres_only = pytest.mark.skipif(
    connection.vendor != "postgresql", reason="Travas de linha (select_for_update) só valem no PostgreSQL."
)


@postgres_only
@pytest.mark.django_db(transaction=True)
def test_two_professionals_cannot_book_the_same_patient_at_once(therapist, patient):
    colleague = _same_clinic_therapist(patient)
    start = timezone.now() + timedelta(days=3)

    results = _race([_booking(patient, therapist, start), _booking(patient, colleague, start)])

    assert results == ["conflict", "ok"]
    assert Appointment.objects.filter(patient=patient, start_time=start).count() == 1


@postgres_only
@pytest.mark.django_db(transaction=True)
def test_two_professionals_cannot_book_the_same_room_at_once(therapist, patient):
    colleague = _same_clinic_therapist(patient)
    other_patient = Patient.objects.create(full_name="Paciente Fictícia Sala", therapist=colleague)
    other_patient.organization = patient.organization
    other_patient.save(update_fields=["organization"])
    room = Room.objects.create(therapist=therapist, name="Sala Fictícia", organization=patient.organization)
    start = timezone.now() + timedelta(days=3)

    results = _race(
        [
            _booking(patient, therapist, start, room=room),
            _booking(other_patient, colleague, start, room=room),
        ]
    )

    assert results == ["conflict", "ok"]
    assert Appointment.objects.filter(room=room, start_time=start).count() == 1
