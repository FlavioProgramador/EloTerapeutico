"""Varredura de escrita entre clínicas.

A varredura de leitura (``test_role_leaks``) só faz GET. Aqui, o dono de outra
clínica tenta POST, PUT, PATCH e DELETE em toda rota que recebe um id, com os
ids da clínica-alvo. Nenhuma pode dar certo e nada da clínica-alvo pode mudar.
Uma rota nova entra na varredura sozinha.
"""

from __future__ import annotations

import re

import pytest

from apps.communications.tests.test_system_notifications import client_for, make_organization, make_user
from apps.core.tests import test_role_leaks
from apps.core.tests.test_role_leaks import RECORD, Role, addresses
from apps.documents.models import GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.forms.models import FormTemplate, TherapeuticForm
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient
from apps.records.models import ClinicalDocument, ClinicalExport, Evolution
from apps.scheduling.models import Appointment

pytestmark = pytest.mark.django_db

# Mesma clínica populada e mesmo contexto da varredura de leitura.
clinic = test_role_leaks.clinic
_clinic_context = test_role_leaks._clinic_context
_no_limits = test_role_leaks._no_limits

METHODS = ("post", "put", "patch", "delete")
# O id aqui é de um catálogo global (modelos do sistema), não da clínica-alvo;
# o modelo próprio de uma clínica tem teste separado abaixo.
GLOBAL_CATALOGS = re.compile(r"/forms/from-template/")


def snapshot(organization):
    """O que a clínica-alvo tem: se algo mudar, outra clínica escreveu nela."""

    return {
        "patients": sorted(Patient.objects.filter(organization=organization).values_list("pk", "full_name", "status")),
        "evolutions": sorted(
            Evolution.objects.filter(organization=organization).values_list("pk", "content", "is_confidential")
        ),
        "appointments": sorted(
            Appointment.objects.filter(organization=organization).values_list("pk", "status", "start_time")
        ),
        "charges": sorted(
            FinancialTransaction.objects.filter(organization=organization).values_list(
                "pk", "amount", "paid_amount", "payment_status"
            )
        ),
        "documents": sorted(ClinicalDocument.objects.filter(organization=organization).values_list("pk", "deleted_at")),
        "exports": sorted(ClinicalExport.objects.filter(organization=organization).values_list("pk", "status")),
        "issued": sorted(GeneratedDocument.objects.filter(organization=organization).values_list("pk", "status")),
    }


def attempts(client, clinic):
    """Toda rota com id da clínica-alvo, com cada método de escrita."""

    client.raise_request_exception = False
    # Só rotas com um id da clínica-alvo no caminho: as demais agem sobre a
    # própria conta ou clínica de quem pede (perfil, logo, preferências).
    targets = {str(pk) for pk in clinic["ids"]} | set(clinic["uuids"]) | {str(clinic["organization"].pk)}
    for address in addresses(clinic):
        if "?" in address or GLOBAL_CATALOGS.search(address) or not targets & set(address.strip("/").split("/")):
            continue
        for method in METHODS:
            response = getattr(client, method)(address, {}, format="json")
            yield address, method, response.status_code


def test_other_clinic_cannot_write_on_our_records(clinic):
    stranger = make_user("fora.escrita@example.test", "Pessoa de fora")
    other = make_organization(stranger, "outra-escrita")
    OrganizationMembership.objects.filter(organization=other).update(role=Role.OWNER)
    before = snapshot(clinic["organization"])

    tried = list(attempts(client_for(stranger, other), clinic))
    accepted = sorted(
        f"{method.upper()} {address} -> {code}" for address, method, code in tried if 200 <= code < 300 or code >= 500
    )

    # Sem isto, uma varredura que deixasse de achar as rotas passaria em silêncio.
    assert len({address for address, _, _ in tried}) > 100
    assert accepted == []
    after = snapshot(clinic["organization"])
    assert after == before
    # O conteúdo é cifrado no banco: confere pelo valor lido, não por filtro.
    assert RECORD in {content for _, content, _ in after["evolutions"]}


def test_other_clinic_cannot_copy_our_own_form_template(clinic):
    template = FormTemplate.objects.create(
        organization=clinic["organization"], is_system_template=False, name="Modelo da clínica", category="outro"
    )
    stranger = make_user("fora.modelo@example.test", "Pessoa de fora")
    other = make_organization(stranger, "outra-modelo")

    response = client_for(stranger, other).post(f"/api/v1/forms/from-template/{template.pk}/", {}, format="json")

    assert response.status_code == 404
    assert not TherapeuticForm.objects.filter(organization=other).exists()
