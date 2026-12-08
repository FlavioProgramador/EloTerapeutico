# ruff: noqa: F811 - a fixture "clinic" vem do módulo de notificações e é usada como parâmetro.
"""Oferta automática: sessão cancelada vira oferta para quem está na lista de espera."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.communications.models import Communication, InAppNotification
from apps.communications.tests.test_system_notifications import (  # noqa: F401 - fixture
    add_member,
    client_for,
    clinic,
    make_appointment,
    make_organization,
    make_user,
)
from apps.organizations.models import OrganizationMembership, OrganizationSettings
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, WaitlistEntry, WaitlistOffer
from apps.scheduling.services import update_appointment_status
from apps.scheduling.services.waitlist import accept_offer

pytestmark = pytest.mark.django_db


def _turn_on(organization, value: bool = True) -> None:
    OrganizationSettings.objects.update_or_create(organization=organization, defaults={"auto_offer_waitlist": value})


def _patient(organization, therapist, name: str, email: str = "") -> Patient:
    return Patient.objects.create(
        organization=organization,
        therapist=therapist,
        full_name=name,
        email=email,
        status=Patient.Status.ACTIVE,
    )


def _waiting(organization, patient, **preferences) -> WaitlistEntry:
    return WaitlistEntry.objects.create(organization=organization, patient=patient, **preferences)


def _cancel(appointment, actor, capture):
    with capture(execute=True):
        update_appointment_status(
            actor=actor,
            appointment=appointment,
            validated_data={"status": Appointment.Status.CANCELLED, "cancellation_reason": "Paciente viajou."},
        )


def test_nothing_is_offered_while_the_option_is_off(clinic, django_capture_on_commit_callbacks):
    org, therapist = clinic["organization"], clinic["therapist"]
    _waiting(org, _patient(org, therapist, "Espera Um", "espera.um@example.test"))
    appointment = make_appointment(clinic, actor=therapist)

    _cancel(appointment, therapist, django_capture_on_commit_callbacks)

    assert WaitlistOffer.objects.count() == 0


def test_cancelled_slot_is_offered_to_everyone_who_fits(clinic, django_capture_on_commit_callbacks):
    org, therapist = clinic["organization"], clinic["therapist"]
    _turn_on(org)
    start = timezone.localtime(timezone.now() + timedelta(days=3)).replace(hour=10, minute=0, second=0, microsecond=0)
    appointment = make_appointment(clinic, actor=therapist, start=start)

    first = _waiting(org, _patient(org, therapist, "Espera Um", "espera.um@example.test"))
    second = _waiting(org, _patient(org, therapist, "Espera Dois", "espera.dois@example.test"), period="morning")
    evening_only = _waiting(org, _patient(org, therapist, "Só Noite", "so.noite@example.test"), period="evening")
    no_email = _waiting(org, _patient(org, therapist, "Sem Email"))
    who_cancelled = _waiting(org, clinic["patient"])

    _cancel(appointment, therapist, django_capture_on_commit_callbacks)

    offered = set(WaitlistOffer.objects.values_list("entry_id", flat=True))
    assert offered == {first.pk, second.pk}
    for entry in (evening_only, no_email, who_cancelled):
        assert entry.pk not in offered
    offer = WaitlistOffer.objects.get(entry=first)
    assert (offer.start_time, offer.end_time, offer.therapist_id) == (
        appointment.start_time,
        appointment.end_time,
        therapist.pk,
    )
    assert offer.session_value == appointment.session_value
    assert offer.created_by is None
    emails = Communication.objects.filter(source_event="waitlist.offer")
    assert emails.count() == 2

    # A equipe sabe que a vaga saiu e quem precisa de contato à mão.
    note = InAppNotification.objects.get(recipient=therapist, notification_type="waitlist.auto_offered")
    assert "2 pessoas" in note.message
    assert "1 " in note.message and "sem e-mail" in note.message
    assert "Espera" not in note.message


def test_first_to_accept_keeps_the_slot_even_without_a_team_member_behind_the_offer(
    clinic, django_capture_on_commit_callbacks
):
    org, therapist = clinic["organization"], clinic["therapist"]
    _turn_on(org)
    first = _waiting(org, _patient(org, therapist, "Espera Um", "espera.um@example.test"))
    second = _waiting(org, _patient(org, therapist, "Espera Dois", "espera.dois@example.test"))
    _cancel(make_appointment(clinic, actor=therapist), therapist, django_capture_on_commit_callbacks)

    with django_capture_on_commit_callbacks(execute=True):
        accepted = accept_offer(WaitlistOffer.objects.get(entry=first))

    assert accepted.status == WaitlistOffer.Status.ACCEPTED
    assert accepted.appointment.status == Appointment.Status.CONFIRMED
    assert WaitlistOffer.objects.get(entry=second).status == WaitlistOffer.Status.TAKEN


def test_last_minute_cancellations_are_not_offered(clinic, django_capture_on_commit_callbacks):
    org, therapist = clinic["organization"], clinic["therapist"]
    _turn_on(org)
    _waiting(org, _patient(org, therapist, "Espera Um", "espera.um@example.test"))
    soon = make_appointment(clinic, actor=therapist, start=timezone.now() + timedelta(minutes=90))

    _cancel(soon, therapist, django_capture_on_commit_callbacks)

    assert WaitlistOffer.objects.count() == 0


def test_someone_with_an_open_offer_does_not_get_another(clinic, django_capture_on_commit_callbacks):
    org, therapist = clinic["organization"], clinic["therapist"]
    _turn_on(org)
    entry = _waiting(org, _patient(org, therapist, "Espera Um", "espera.um@example.test"))
    first = make_appointment(clinic, actor=therapist, start=timezone.now() + timedelta(days=2))
    second = make_appointment(clinic, actor=therapist, start=timezone.now() + timedelta(days=4))

    _cancel(first, therapist, django_capture_on_commit_callbacks)
    _cancel(second, therapist, django_capture_on_commit_callbacks)

    assert WaitlistOffer.objects.filter(entry=entry).count() == 1


def test_another_clinic_waitlist_is_never_offered(clinic, django_capture_on_commit_callbacks):
    org, therapist = clinic["organization"], clinic["therapist"]
    _turn_on(org)
    other_owner = make_user("dona.outra.espera@example.test", "Dona da Outra")
    other = make_organization(other_owner, "outra-espera")
    _turn_on(other)
    _waiting(other, _patient(other, other_owner, "Paciente Outra Clínica", "outra.clinica@example.test"))

    _cancel(make_appointment(clinic, actor=therapist), therapist, django_capture_on_commit_callbacks)

    assert WaitlistOffer.objects.count() == 0
    assert not Communication.objects.filter(organization=other).exists()


def test_settings_endpoint_exposes_the_option(clinic):
    org = clinic["organization"]
    owner = make_user("dona.config.espera@example.test", "Dona Config")
    add_member(org, owner, OrganizationMembership.Role.OWNER)
    client = client_for(owner, org)
    url = f"/api/v1/organizations/{org.pk}/settings/"

    assert client.get(url).data["auto_offer_waitlist"] is False
    response = client.patch(url, {"auto_offer_waitlist": True}, format="json")
    assert response.status_code == 200, response.data
    assert OrganizationSettings.objects.get(organization=org).auto_offer_waitlist is True
