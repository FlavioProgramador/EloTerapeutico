"""Itens empatados na ordem da lista aparecem uma única vez, sempre na mesma posição."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.db.models import F
from django.urls import reverse
from django.utils import timezone

from apps.communications.models import InAppNotification, PublicCommunicationActionToken
from apps.communications.tests.test_system_notifications import (
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.core.api.pagination import with_tiebreaker
from apps.finances.models import FinancialTransaction
from apps.forms.models import FormSubmission, TherapeuticForm
from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.scheduling.models import Appointment

TOTAL = 5


class Clinic:
    def __init__(self):
        self.user = make_user("paginas@example.test", "Ana Páginas")
        self.organization = make_organization(self.user, "paginas")
        self.patient = make_patient(self.organization, self.user)
        self.client = client_for(self.user, self.organization)
        self.moment = timezone.now()

    def tie(self, queryset):
        """Grava o mesmo instante em todos os registros, como num cadastro em lote."""

        queryset.update(created_at=self.moment)


@pytest.fixture
def clinic(db):
    return Clinic()


def evolutions(clinic):
    for _ in range(TOTAL):
        Evolution.objects.create(
            organization=clinic.organization,
            patient=clinic.patient,
            created_by=clinic.user,
            session_date=timezone.localdate(),
            content="Texto fictício",
        )
    clinic.tie(Evolution.objects.all())
    return Evolution


def submissions(clinic):
    form = TherapeuticForm.objects.create(
        organization=clinic.organization,
        owner=clinic.user,
        name="Formulário fictício",
        created_by=clinic.user,
        updated_by=clinic.user,
    )
    for _ in range(TOTAL):
        FormSubmission.objects.create(
            organization=clinic.organization,
            form=form,
            owner=clinic.user,
            patient=clinic.patient,
            professional=clinic.user,
        )
    clinic.tie(FormSubmission.objects.all())
    return FormSubmission


def notifications(clinic):
    for number in range(TOTAL):
        InAppNotification.objects.create(
            organization=clinic.organization,
            owner=clinic.user,
            recipient=clinic.user,
            title=f"Aviso {number}",
            message="Aviso fictício",
        )
    clinic.tie(InAppNotification.objects.all())
    return InAppNotification


def charges(clinic):
    for _ in range(TOTAL):
        FinancialTransaction.objects.create(
            organization=clinic.organization,
            patient=clinic.patient,
            therapist=clinic.user,
            amount=Decimal("150.00"),
            due_date=timezone.localdate(),
        )
    clinic.tie(FinancialTransaction.objects.all())
    return FinancialTransaction


def appointments(clinic):
    for number in range(TOTAL):
        start = clinic.moment + timedelta(days=number + 1)
        Appointment.objects.create(
            organization=clinic.organization,
            patient=clinic.patient,
            therapist=clinic.user,
            start_time=start,
            end_time=start + timedelta(minutes=50),
            session_value=100,
        )
    return Appointment


@pytest.mark.parametrize(
    ("create", "route", "params", "newest_first"),
    [
        (evolutions, "evolution-list", {}, True),
        (evolutions, "clinical-evolutions", {}, True),
        (submissions, "forms-submissions", {}, True),
        (notifications, "communication-notification-list", {}, True),
        (notifications, "communication-notification-list", {"ordering": "created_at"}, False),
        (charges, "transaction-list", {}, True),
        (charges, "transaction-list", {"ordering": "amount"}, False),
        (appointments, "appointment-list", {"ordering": "-session_value"}, True),
    ],
)
def test_tied_rows_appear_once_across_pages(clinic, create, route, params, newest_first):
    model = create(clinic)
    kwargs = {}
    if route == "clinical-evolutions":
        kwargs = {"patient_id": clinic.patient.pk}
    if route == "forms-submissions":
        kwargs = {"form_id": TherapeuticForm.objects.get().pk}
    url = reverse(route, kwargs=kwargs)

    seen = []
    for page in range(1, 4):
        response = clinic.client.get(url, {**params, "page": page, "page_size": 2})
        assert response.status_code == 200, response.data
        seen += [row.get("public_id") or row["id"] for row in response.data["results"]]

    key = "public_id" if model is InAppNotification else "pk"
    expected = list(model.objects.order_by("-pk" if newest_first else "pk").values_list(key, flat=True))
    assert [str(item) for item in seen] == [str(item) for item in expected]


def test_report_table_pages_do_not_repeat_tied_rows(clinic):
    from apps.reports.services.periods import page_queryset

    charges(clinic)
    rows = FinancialTransaction.objects.order_by("-created_at")
    seen = [
        item.pk
        for page in (1, 2, 3)
        for item in page_queryset(rows, {"page": page, "page_size": 2})["items"]
    ]
    assert seen == list(FinancialTransaction.objects.order_by("-pk").values_list("pk", flat=True))


@pytest.mark.parametrize(
    ("queryset", "expected"),
    [
        (lambda: Evolution.objects.all(), ("-session_date", "-created_at", "-pk")),  # ordem do modelo
        (lambda: Patient.objects.order_by("full_name"), ("full_name", "pk")),
        (lambda: Patient.objects.order_by("full_name", "-created_at"), ("full_name", "-created_at", "-pk")),
        (lambda: Patient.objects.order_by("full_name", "id"), ("full_name", "id")),
        (lambda: Patient.objects.order_by("-pk"), ("-pk",)),
    ],
)
def test_tiebreaker_follows_the_direction_of_the_list(queryset, expected):
    assert with_tiebreaker(queryset()).query.order_by == expected


def test_tiebreaker_accepts_expressions():
    ordering = with_tiebreaker(Patient.objects.order_by(F("birth_date").desc(nulls_last=True))).query.order_by
    assert ordering[-1] == "-pk"


@pytest.mark.parametrize(
    "rows",
    [
        lambda: Patient.objects.order_by(),  # sem ordem não há o que desempatar
        lambda: PublicCommunicationActionToken.objects.none(),  # modelo sem ordem padrão
        lambda: Patient.objects.order_by("full_name")[:10],
        lambda: Patient.objects.order_by("status").values("status"),
        lambda: ["a", "b"],
    ],
)
def test_tiebreaker_leaves_other_collections_alone(rows):
    rows = rows()
    assert with_tiebreaker(rows) is rows
