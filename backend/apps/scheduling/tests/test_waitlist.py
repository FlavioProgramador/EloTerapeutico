# ruff: noqa: F811 - a fixture "clinic" vem do módulo de notificações e é usada como parâmetro.
"""Lista de espera: quem combina com o horário, oferta de vaga e aceite pelo paciente."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.tests.test_system_notifications import (  # noqa: F401 - fixture
    add_member,
    client_for,
    clinic,
    make_appointment,
    make_patient,
    make_user,
)
from apps.organizations.models import OrganizationMembership
from apps.scheduling.models import Appointment, WaitlistEntry, WaitlistOffer

pytestmark = pytest.mark.django_db
BASE = "/api/v1/scheduling/waitlist/"


def _next_weekday_at(weekday: int, hour: int):
    now = timezone.localtime()
    days = (weekday - now.weekday()) % 7 or 7
    return (now + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)


def _slot_params(start, therapist):
    return {
        "start_time": start.isoformat(),
        "end_time": (start + timedelta(minutes=50)).isoformat(),
        "therapist": therapist.pk,
    }


def _public(link: str):
    token = link.rsplit("/", 1)[-1]
    return f"/api/v1/public/communications/actions/{token}/"


def test_reception_adds_and_finds_matching_people(clinic):
    desk = client_for(clinic["receptionist"], clinic["organization"])
    created = desk.post(
        BASE,
        {"patient": clinic["patient"].pk, "weekdays": [1, 3], "period": "evening", "notes": "Prefere depois do trabalho"},
        format="json",
    )
    assert created.status_code == 201, created.data

    tuesday_evening = _next_weekday_at(1, 19)
    tuesday_morning = _next_weekday_at(1, 9)
    friday_evening = _next_weekday_at(4, 19)
    for start, expected in ((tuesday_evening, 1), (tuesday_morning, 0), (friday_evening, 0)):
        data = desk.get(BASE + "matches/", _slot_params(start, clinic["therapist"])).data
        assert data["count"] == expected, start


def test_offer_link_lets_patient_take_the_slot_first_come(clinic, django_capture_on_commit_callbacks):
    desk = client_for(clinic["receptionist"], clinic["organization"])
    second_patient = make_patient(clinic["organization"], clinic["therapist"], cpf="111.444.777-35")
    first = WaitlistEntry.objects.create(organization=clinic["organization"], patient=clinic["patient"])
    second = WaitlistEntry.objects.create(organization=clinic["organization"], patient=second_patient)
    start = timezone.now() + timedelta(days=2)

    links = []
    for entry in (first, second):
        response = desk.post(f"{BASE}{entry.pk}/offer/", _slot_params(start, clinic["therapist"]), format="json")
        assert response.status_code == 201, response.data
        links.append(response.data["link"])

    page = APIClient().get(_public(links[0])).data
    assert page["offer"]["can_respond"] is True
    assert page["offer"]["patient_first_name"] == "Paciente"
    assert "Fictício" not in str(page)

    with django_capture_on_commit_callbacks(execute=True):
        accepted = APIClient().post(_public(links[0]) + "accept-offer/", {}, format="json")
    assert accepted.data["offer_status"] == "accepted"
    appointment = Appointment.objects.get(patient=clinic["patient"], start_time=start)
    assert appointment.status == Appointment.Status.CONFIRMED
    first.refresh_from_db()
    assert first.status == WaitlistEntry.Status.SCHEDULED and first.appointment == appointment

    # A outra pessoa chega tarde: a vaga aparece como preenchida e ela continua na lista.
    late = APIClient().get(_public(links[1])).data["offer"]
    assert late["can_respond"] is False and late["status"] == "taken"
    second.refresh_from_db()
    assert second.status == WaitlistEntry.Status.WAITING


def test_slot_filled_meanwhile_is_reported_as_taken(clinic):
    desk = client_for(clinic["receptionist"], clinic["organization"])
    entry = WaitlistEntry.objects.create(organization=clinic["organization"], patient=clinic["patient"])
    start = timezone.now() + timedelta(days=3)
    link = desk.post(f"{BASE}{entry.pk}/offer/", _slot_params(start, clinic["therapist"]), format="json").data["link"]

    other = make_patient(clinic["organization"], clinic["therapist"], cpf="390.533.447-05")
    Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=other,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
    )
    response = APIClient().post(_public(link) + "accept-offer/", {}, format="json")
    assert response.data["offer_status"] == "taken"
    assert WaitlistOffer.objects.get(entry=entry).status == WaitlistOffer.Status.TAKEN
    entry.refresh_from_db()
    assert entry.status == WaitlistEntry.Status.WAITING


def test_cannot_offer_a_busy_slot_and_decline_keeps_waiting(clinic):
    desk = client_for(clinic["receptionist"], clinic["organization"])
    entry = WaitlistEntry.objects.create(organization=clinic["organization"], patient=clinic["patient"])
    busy = make_appointment(clinic, actor=clinic["therapist"])
    refused = desk.post(f"{BASE}{entry.pk}/offer/", _slot_params(busy.start_time, clinic["therapist"]), format="json")
    assert refused.status_code == 400

    start = busy.start_time + timedelta(hours=3)
    link = desk.post(f"{BASE}{entry.pk}/offer/", _slot_params(start, clinic["therapist"]), format="json").data["link"]
    assert APIClient().post(_public(link) + "decline-offer/", {}, format="json").data["offer_status"] == "declined"
    entry.refresh_from_db()
    assert entry.status == WaitlistEntry.Status.WAITING


def test_therapist_only_sees_own_patients_and_other_clinic_sees_nothing(clinic):
    colleague = make_user("colega.espera@example.test", "Colega Terapeuta")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    WaitlistEntry.objects.create(organization=clinic["organization"], patient=clinic["patient"])

    assert client_for(clinic["therapist"], clinic["organization"]).get(BASE).data["pagination"]["count"] == 1
    assert client_for(colleague, clinic["organization"]).get(BASE).data["pagination"]["count"] == 0

    from apps.communications.tests.test_system_notifications import make_organization

    stranger = make_user("outra.clinica.espera@example.test", "Outra Pessoa")
    other_org = make_organization(stranger, "outra-clinica-espera")
    assert client_for(stranger, other_org).get(BASE).data["pagination"]["count"] == 0
    blocked = client_for(stranger, other_org).post(BASE, {"patient": clinic["patient"].pk}, format="json")
    assert blocked.status_code == 400


@pytest.mark.parametrize(("value", "charges"), [("180.00", 1), ("0.00", 0)])
def test_accepted_offer_creates_the_charge_like_a_confirmation(clinic, value, charges):
    from apps.finances.models import FinancialTransaction

    desk = client_for(clinic["receptionist"], clinic["organization"])
    entry = WaitlistEntry.objects.create(organization=clinic["organization"], patient=clinic["patient"])
    start = timezone.now() + timedelta(days=2)
    params = {**_slot_params(start, clinic["therapist"]), "session_value": value}
    link = desk.post(f"{BASE}{entry.pk}/offer/", params, format="json").data["link"]
    WaitlistOffer.objects.update(session_value=value)
    for _ in range(2):  # responder de novo não duplica
        APIClient().post(_public(link) + "accept-offer/", {}, format="json")
    appointment = Appointment.objects.get(patient=clinic["patient"], start_time=start)
    assert appointment.status == Appointment.Status.CONFIRMED
    found = FinancialTransaction.objects.filter(appointment=appointment)
    assert found.count() == charges
    if charges:
        charge = found.get()
        assert charge.amount == appointment.session_value and charge.payment_status == "pending"
        assert charge.organization == clinic["organization"] and charge.therapist == clinic["therapist"]
