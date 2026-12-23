"""Criação de evolução e anamnese pelas rotas antigas do prontuário."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.communications.tests.test_system_notifications import (
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.records.models import Anamnesis, Evolution
from apps.scheduling.models import Appointment

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def without_automatic_organization(monkeypatch):
    """O conftest preenche a organização ao salvar, o que escondia a falta dela na rota."""

    monkeypatch.setattr("conftest._derive_organization", lambda instance: None)


def make_clinic(slug):
    user = make_user(f"{slug}@example.test")
    organization = make_organization(user, slug)
    return user, organization, make_patient(organization, user)


def make_appointment(user, organization, patient):
    start = timezone.now() - timedelta(hours=2)
    return Appointment.objects.create(
        organization=organization,
        patient=patient,
        therapist=user,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=100,
    )


def create(user, organization, patient, **extra):
    return client_for(user, organization).post(
        reverse("evolution-list"),
        {
            "patient": patient.pk,
            "content": "Texto fictício",
            "session_date": timezone.localdate().isoformat(),
            **extra,
        },
        format="json",
    )


def test_evolution_is_created_in_the_organization_of_the_patient():
    user, organization, patient = make_clinic("evolucao-a")
    appointment = make_appointment(user, organization, patient)
    response = create(user, organization, patient, appointment=appointment.pk)
    assert response.status_code == 201, response.data
    evolution = Evolution.objects.get()
    assert evolution.organization == organization
    assert evolution.created_by == user
    assert evolution.appointment == appointment


def test_appointment_of_another_clinic_is_refused():
    user, organization, patient = make_clinic("evolucao-b")
    foreign = make_appointment(*make_clinic("evolucao-c"))
    response = create(user, organization, patient, appointment=foreign.pk)
    assert response.status_code == 400
    assert "appointment" in response.data["error"]["details"]
    assert not Evolution.objects.exists()


def test_patient_of_another_clinic_is_refused():
    user, organization, _ = make_clinic("evolucao-d")
    _, _, foreign = make_clinic("evolucao-e")
    assert create(user, organization, foreign).status_code == 400
    assert not Evolution.objects.exists()


def test_anamnesis_is_created_in_the_organization_of_the_patient():
    user, organization, patient = make_clinic("anamnese-a")
    response = client_for(user, organization).post(
        reverse("patient-anamnesis", args=[patient.pk]), {"chief_complaint": "Texto fictício"}, format="json"
    )
    assert response.status_code == 201, response.data
    anamnesis = Anamnesis.objects.get()
    assert (anamnesis.organization, anamnesis.patient) == (organization, patient)
    assert anamnesis.created_by == user


def test_anamnesis_for_a_patient_of_another_clinic_is_refused():
    user, organization, _ = make_clinic("anamnese-b")
    _, _, foreign = make_clinic("anamnese-c")
    url = reverse("patient-anamnesis", args=[foreign.pk])
    assert client_for(user, organization).post(url, {"chief_complaint": "x"}, format="json").status_code == 404
    assert not Anamnesis.objects.exists()
