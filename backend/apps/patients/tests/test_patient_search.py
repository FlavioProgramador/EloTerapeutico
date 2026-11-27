"""Busca de pacientes usada nos seletores (ex.: formulário de nova sessão)."""

import pytest
from django.urls import reverse
from rest_framework.test import APIClient

from apps.patients.api.filters import accent_insensitive_pattern
from apps.patients.models import Patient
from apps.users.models import User


@pytest.fixture
def search_setup(db):
    therapist = User.objects.create_user(
        email="busca-terapeuta@example.test",
        password="safe-password",
        full_name="Terapeuta Busca",
        role=User.Role.THERAPIST,
    )
    other = User.objects.create_user(
        email="busca-outro@example.test",
        password="safe-password",
        full_name="Outro Terapeuta",
        role=User.Role.THERAPIST,
    )
    patient = Patient.objects.create(
        full_name="João Conceição Fictício",
        cpf="52998224725",
        email="joao.ficticio@example.test",
        phone="(11) 98765-4321",
        therapist=therapist,
    )
    Patient.objects.create(full_name="Ana Fictícia", therapist=therapist)
    foreign = Patient.objects.create(
        full_name="João Estrangeiro Fictício",
        cpf="11144477735",
        therapist=other,
    )
    client = APIClient()
    client.force_authenticate(therapist)
    return client, patient, foreign


def _ids(client, term):
    response = client.get(reverse("patient-list"), {"search": term})
    assert response.status_code == 200
    return [item["id"] for item in response.data["results"]]


@pytest.mark.django_db
@pytest.mark.parametrize(
    "term",
    [
        "529.982.247-25",
        "52998224725",
        "joao conceicao",
        "JOÃO",
        "conceição",
        "joao.ficticio@example",
        "98765-4321",
        "11987654321",
    ],
)
def test_search_finds_patient_by_any_identifier(search_setup, term):
    client, patient, foreign = search_setup
    ids = _ids(client, term)
    assert ids == [patient.id]
    assert foreign.id not in ids


def test_accent_pattern_escapes_regex_characters():
    pattern = accent_insensitive_pattern("a.b(")
    assert pattern.startswith("[aáàâãäAÁÀÂÃÄ]")
    assert "\\." in pattern and "\\(" in pattern
