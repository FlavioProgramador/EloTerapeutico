"""A aba Automações não pode abrir vazia para quem criou a clínica depois do cadastro."""

from __future__ import annotations

import pytest
from django.test import override_settings

from ..models import CommunicationAutomation, CommunicationTemplate
from .test_communications import authenticated_client, other_therapist, therapist  # noqa: F401

URL = "/api/v1/communications/automations/"


def _results(response):
    data = response.json()
    return data["results"] if isinstance(data, dict) and "results" in data else data


@pytest.mark.django_db
@override_settings(BILLING_REQUIRE_SUBSCRIPTION=False)
def test_first_list_installs_suggested_automations_disabled(authenticated_client, therapist):  # noqa: F811
    if not CommunicationTemplate.objects.filter(is_system_template=True).exists():
        pytest.skip("Modelos do sistema não carregados nesta base de teste.")
    organization = therapist.test_organization
    assert not CommunicationAutomation.objects.filter(organization=organization).exists()

    response = authenticated_client.get(URL)

    assert response.status_code == 200
    items = _results(response)
    assert items, "a lista deveria trazer as automações sugeridas"
    assert all(item["is_active"] is False for item in items)
    names = {item["name"] for item in items}
    assert "Lembrete 24 horas antes" in names


@pytest.mark.django_db
@override_settings(BILLING_REQUIRE_SUBSCRIPTION=False)
def test_list_does_not_duplicate_or_leak_between_clinics(
    authenticated_client, therapist, other_therapist  # noqa: F811
):
    if not CommunicationTemplate.objects.filter(is_system_template=True).exists():
        pytest.skip("Modelos do sistema não carregados nesta base de teste.")
    first = len(_results(authenticated_client.get(URL)))
    second = len(_results(authenticated_client.get(URL)))

    assert first == second
    assert not CommunicationAutomation.objects.filter(
        organization=other_therapist.test_organization
    ).exists()
