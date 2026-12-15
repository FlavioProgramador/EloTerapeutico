"""A mesma lista, com 2 ou com 6 itens, custa o mesmo número de consultas."""

from __future__ import annotations

from datetime import date, time, timedelta

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, Plan, PlanPrice
from apps.communications.models import CommunicationTemplate
from apps.communications.tests.test_system_notifications import (
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.records.models import Evolution, EvolutionAddendum, TreatmentGoal
from apps.scheduling.models import (
    Appointment,
    AppointmentRecurrence,
    TelemedicineParticipantSession,
    TelemedicineRoom,
)

pytestmark = pytest.mark.django_db


class Clinic:
    def __init__(self):
        self.user = make_user("consultas@example.test", "Ana Consultas")
        self.organization = make_organization(self.user, "consultas")
        self.patient = make_patient(self.organization, self.user)
        self.client = client_for(self.user, self.organization)
        self.number = 0

    def next(self) -> int:
        self.number += 1
        return self.number

    def appointment(self, **extra) -> Appointment:
        start = timezone.now() + timedelta(days=self.next())
        values = {
            "organization": self.organization,
            "patient": self.patient,
            "therapist": self.user,
            "start_time": start,
            "end_time": start + timedelta(minutes=50),
            "session_value": 100,
        }
        return Appointment.objects.create(**{**values, **extra})


@pytest.fixture
def clinic():
    return Clinic()


def make_order(clinic):
    plan, _ = Plan.objects.get_or_create(slug="plano-teste", defaults={"name": "Plano de teste", "price": 100})
    price, _ = PlanPrice.objects.get_or_create(
        slug="plano-teste-mensal",
        defaults={
            "plan": plan,
            "name": "Mensal",
            "billing_interval": PlanPrice.BillingInterval.MONTHLY,
            "billing_model": PlanPrice.BillingModel.ONE_TIME,
            "total_amount": 100,
        },
    )
    number = clinic.next()
    order = BillingOrder.objects.create(
        user=clinic.user,
        plan=plan,
        plan_price=price,
        billing_model=price.billing_model,
        billing_interval=price.billing_interval,
        total_amount=100,
        external_reference=f"pedido-{number}",
        idempotency_key=f"chave-{number}",
    )
    today = timezone.localdate()
    for index, (status, due) in enumerate(
        [
            (Payment.Status.CONFIRMED, today - timedelta(days=30)),
            (Payment.Status.RECEIVED, today - timedelta(days=60)),
            (Payment.Status.PENDING, today + timedelta(days=40)),
            (Payment.Status.OVERDUE, today + timedelta(days=10)),
            (Payment.Status.CANCELED, today - timedelta(days=90)),
        ]
    ):
        Payment.objects.create(
            billing_order=order,
            user=clinic.user,
            amount=20,
            status=status,
            due_date=due,
            gateway_payment_id=f"pagamento-{number}-{index}",
        )


def check_order(row):
    assert row["paid_installments"] == 2
    assert str(row["next_due_date"]) == str(timezone.localdate() + timedelta(days=10))


def make_template(clinic):
    CommunicationTemplate.objects.create(
        organization=clinic.organization,
        owner=clinic.user,
        created_by=clinic.user,
        updated_by=clinic.user,
        name=f"Modelo de teste {clinic.next()}",
        slug=f"modelo-{clinic.number}",
        channel="email",
        subject_template="Aviso",
        body_template="Olá",
    )


def check_template(row):
    assert row["can_edit"] is True


def make_recurrence(clinic):
    recurrence = AppointmentRecurrence.objects.create(
        organization=clinic.organization,
        patient=clinic.patient,
        therapist=clinic.user,
        frequency=AppointmentRecurrence.Frequency.WEEKLY,
        starts_on=date(2026, 1, 5),
        start_time=time(9, 0),
        created_by=clinic.user,
    )
    past = timezone.now() - timedelta(days=100 + clinic.next())
    clinic.appointment(
        recurrence=recurrence,
        start_time=past,
        end_time=past + timedelta(minutes=50),
        status=Appointment.Status.COMPLETED,
    )
    clinic.appointment(recurrence=recurrence, status=Appointment.Status.CANCELLED)
    clinic.appointment(recurrence=recurrence)
    clinic.appointment(recurrence=recurrence)


def check_recurrence(row):
    following = (
        Appointment.objects.filter(recurrence_id=row["id"], start_time__gte=timezone.now(), status="scheduled")
        .order_by("start_time")
        .first()
    )
    assert row["occurrences_count"] == 4
    assert row["completed_count"] == 1
    assert row["next_occurrence_id"] == following.pk
    assert row["next_occurrence_at"] == following.start_time


def make_room(clinic):
    appointment = clinic.appointment(modality="online")
    room, _ = TelemedicineRoom.objects.get_or_create(
        appointment=appointment,
        defaults={"organization": clinic.organization, "expires_at": appointment.end_time},
    )
    for identity, left_at in (("dentro", None), ("saiu", timezone.now())):
        TelemedicineParticipantSession.objects.create(
            organization=clinic.organization,
            room=room,
            role=TelemedicineParticipantSession.Role.PATIENT,
            provider_participant_identity=f"{identity}-{room.pk}",
            left_at=left_at,
        )


def check_room(row):
    assert [set(item) for item in row["active_participants"]] == [
        {"role", "provider_participant_identity", "joined_at"}
    ]
    assert row["active_participants"][0]["provider_participant_identity"] == f"dentro-{row['id']}"


def make_goal(clinic):
    TreatmentGoal.objects.create(
        organization=clinic.organization,
        patient=clinic.patient,
        created_by=clinic.user,
        title=f"Meta {clinic.next()}",
    )


def check_goal(row):
    assert row["created_by_name"] == "Ana Consultas"


def make_evolution(clinic):
    evolution = Evolution.objects.create(
        organization=clinic.organization,
        patient=clinic.patient,
        created_by=clinic.user,
        session_date=timezone.localdate(),
        content="Texto fictício",
    )
    EvolutionAddendum.objects.create(
        evolution=evolution,
        created_by=clinic.user,
        reason="Ajuste",
        content="Texto fictício",
    )


def check_evolution(row):
    assert row["addenda_count"] == 1
    assert row["created_by_name"] == "Ana Consultas"


@pytest.mark.parametrize(
    ("route", "create", "check"),
    [
        ("billing-orders", make_order, check_order),
        ("communication-template-list", make_template, check_template),
        ("appointment-recurrence-list", make_recurrence, check_recurrence),
        ("telemedicine-list", make_room, check_room),
        ("treatment-goals", make_goal, check_goal),
        ("evolution-list", make_evolution, check_evolution),
    ],
)
def test_list_queries_do_not_grow_with_rows(clinic, route, create, check):
    url = reverse(route, kwargs={"patient_id": clinic.patient.pk} if route == "treatment-goals" else None)
    # Os modelos do sistema já enchem a primeira página; a busca deixa só os do teste.
    params = {"search": "Modelo de teste"} if create is make_template else {}

    def measure():
        with CaptureQueriesContext(connection) as queries:
            response = clinic.client.get(url, params)
        assert response.status_code == 200, response.data
        rows = response.data
        return len(queries), rows["results"] if isinstance(rows, dict) else rows

    for _ in range(2):
        create(clinic)
    measure()  # aquece caches de contexto e de permissão
    few, first_rows = measure()
    for _ in range(4):
        create(clinic)
    many, rows = measure()

    assert len(rows) == len(first_rows) + 4
    for row in rows:
        check(row)
    if create in (make_recurrence, make_evolution):  # do mais novo para o mais antigo
        assert [row["id"] for row in rows] == sorted((row["id"] for row in rows), reverse=True)
    assert many == few, f"{route}: {few} consultas com 2 itens, {many} com 6"


def test_ended_recurrence_answers_with_current_numbers(clinic):
    """Os valores anotados valem só para a lista; a ação responde com o que acabou de mudar."""

    make_recurrence(clinic)
    recurrence = AppointmentRecurrence.objects.get()
    response = clinic.client.post(reverse("appointment-recurrence-end", args=[recurrence.pk]), {}, format="json")
    assert response.status_code == 200, response.data
    assert response.data["next_occurrence_id"] is None
    assert response.data["next_occurrence_at"] is None
    assert (response.data["occurrences_count"], response.data["completed_count"]) == (4, 1)
