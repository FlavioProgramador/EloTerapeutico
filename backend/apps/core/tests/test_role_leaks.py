"""Varredura de vazamento: percorre todas as rotas de leitura com cada cargo.

O conteúdo sigiloso leva uma marca; se ela aparecer na resposta de quem não pode
ver, o teste falha e diz a rota. Uma rota nova entra na varredura sozinha.
"""

from __future__ import annotations

import itertools
import re
from datetime import timedelta
from urllib.parse import quote

import pytest
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.urls import URLResolver, get_resolver
from django.utils import timezone
from rest_framework.request import ForcedAuthentication

from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.documents.models import DocumentTemplate, GeneratedDocument
from apps.finances.models import FinancialTransaction
from apps.finances.models.fiscal import FiscalDocument
from apps.forms.models import FormAnswer, FormField, FormSubmission, TherapeuticForm
from apps.organizations.authentication import TenantSubscriptionJWTAuthentication
from apps.organizations.models import OrganizationMembership
from apps.organizations.services.tenant_context import resolve_request_organization
from apps.records.models import (
    Anamnesis,
    AnamnesisProfile,
    ClinicalDocument,
    ClinicalExport,
    ClinicalFormResponse,
    Evolution,
    EvolutionClinicalData,
    TreatmentGoal,
)
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db

RECORD = "MARCA-PRONTUARIO"
CONFIDENTIAL = "MARCA-CONFIDENCIAL"
MONEY = "MARCA-FINANCEIRO"
NAME = "MARCA-PACIENTE"
PERSONAL = "MARCA-PESSOAL"
ANSWER = "MARCA-RESPOSTA"
ISSUED = "MARCA-EMITIDO"
MARKS = (RECORD, CONFIDENTIAL, MONEY, NAME, ANSWER, ISSUED)
Role = OrganizationMembership.Role
# Ações de escrita disfarçadas de leitura ou que saem para serviços externos.
SKIP = re.compile(r"oauth|public/|logout|schema|stream")


@pytest.fixture
def clinic():
    owner = make_user("dona.varredura@example.test", "Dona Varredura")
    organization = make_organization(owner, "varredura")
    OrganizationMembership.objects.filter(organization=organization).update(role=Role.OWNER)
    patient = make_patient(organization, owner)
    patient.full_name = NAME
    patient.notes = patient.rg = PERSONAL
    patient.save(update_fields=["full_name", "notes", "rg"])
    start = timezone.now() - timedelta(days=1)
    appointment = Appointment.objects.create(
        organization=organization,
        patient=patient,
        therapist=owner,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=100,
    )
    base = {"organization": organization, "patient": patient, "created_by": owner}
    day = timezone.localdate()
    evolution = Evolution.objects.create(**base, content=RECORD, session_date=day)
    # A mais recente é a confidencial: um "último registro" descuidado mostraria esta.
    secret = Evolution.objects.create(**base, content=CONFIDENTIAL, session_date=day, is_confidential=True)
    EvolutionClinicalData.objects.create(evolution=evolution, chief_complaint=RECORD, updated_by=owner)
    anamnesis = Anamnesis.objects.create(**base, chief_complaint=RECORD)
    AnamnesisProfile.objects.create(anamnesis=anamnesis, reason_for_care=RECORD, updated_by=owner)
    goal = TreatmentGoal.objects.create(**base, title=RECORD)
    document = ClinicalDocument.objects.create(
        organization=organization,
        patient=patient,
        original_name=f"{RECORD}.pdf",
        description=RECORD,
        content_type="application/pdf",
        size_bytes=1,
        checksum="0" * 64,
        uploaded_by=owner,
    )
    response = ClinicalFormResponse.objects.create(
        organization=organization, patient=patient, form_name=RECORD, category="outro", therapist=owner
    )
    charge = FinancialTransaction.objects.create(
        organization=organization,
        therapist=owner,
        patient=patient,
        transaction_type="income",
        category="session",
        amount=100,
        paid_amount=100,
        payment_status="paid",
        paid_at=start,
        due_date=day,
        description=MONEY,
    )
    # Arquivos de verdade: sem eles, as rotas de download respondem 404 para todos
    # e a varredura não teria como ver um vazamento.
    attachment = ClinicalDocument.objects.create(
        organization=organization,
        patient=patient,
        evolution=evolution,
        original_name="anexo.txt",
        content_type="text/plain",
        size_bytes=len(RECORD),
        checksum="1" * 64,
        uploaded_by=owner,
        scan_status=ClinicalDocument.ScanStatus.CLEAN,
        file=ContentFile(RECORD.encode(), name="anexo.txt"),
    )
    export = ClinicalExport.objects.create(
        organization=organization,
        patient=patient,
        export_type="Completo",
        filename="prontuario.pdf",
        created_by=owner,
        status=ClinicalExport.Status.COMPLETED,
        expires_at=timezone.now() + timedelta(days=1),
        file=ContentFile(RECORD.encode(), name="prontuario.pdf"),
    )
    FiscalDocument.objects.create(
        organization=organization,
        transaction=charge,
        kind=FiscalDocument.Kind.choices[0][0],
        number="NF-1",
        issued_on=day,
        amount=100,
        recorded_by=owner,
        file=ContentFile(MONEY.encode(), name="nota.pdf"),
    )
    ids = {
        item.pk
        for item in (
            patient,
            appointment,
            secret,
            evolution,
            anamnesis,
            goal,
            document,
            response,
            charge,
            attachment,
            export,
        )
    }
    template = DocumentTemplate.objects.create(
        organization=organization,
        owner=owner,
        name="Modelo",
        category="outro",
        document_type="declaration",
        content="CPF {{paciente.cpf}} nascimento {{paciente.data_nascimento}}",
        created_by=owner,
    )
    issued = GeneratedDocument.objects.create(
        organization=organization,
        owner=owner,
        professional=owner,
        patient=patient,
        template=template,
        title=ISSUED,
        document_type="declaration",
        category="outro",
        document_number="N1",
        template_name_snapshot="Modelo",
        professional_name_snapshot=owner.full_name,
        rendered_content=ISSUED,
    )
    form = TherapeuticForm.objects.create(
        organization=organization, owner=owner, name="Formulário", created_by=owner, updated_by=owner
    )
    field = FormField.objects.create(form=form, type="text", label="Pergunta", order=0)
    submission = FormSubmission.objects.create(
        organization=organization,
        owner=owner,
        professional=owner,
        patient=patient,
        form=form,
        status="submitted",
        submitted_at=start,
        score_band=ANSWER,
    )
    FormAnswer.objects.create(submission=submission, field=field, value=ANSWER)
    ids |= {form.pk, submission.pk}
    uuids = [str(template.public_id), str(issued.public_id)]
    return {
        "owner": owner,
        "organization": organization,
        "patient": patient,
        "ids": sorted(ids),
        "uuids": uuids,
        "template": template,
        "form": form,
    }


def routes(patterns=None, prefix=""):
    for item in patterns if patterns is not None else get_resolver().url_patterns:
        path = prefix + str(item.pattern)
        if isinstance(item, URLResolver):
            yield from routes(item.url_patterns, path)
        elif path.startswith("api/v1/") and "format" not in path and not SKIP.search(path):
            yield path


def addresses(clinic):
    """Cada rota com os parâmetros trocados por todos os ids que existem no cenário."""

    for route in dict.fromkeys(routes()):
        clean = route.replace("^", "").replace("$", "").replace("\\Z", "")
        names = re.findall(r"<(?:(\w+):)?(\w+)>|\(\?P<(\w+)>[^)]*\)", clean)
        options = []
        for kind, name, raw in names:
            name = name or raw
            if name == "organization_id":
                options.append([str(clinic["organization"].pk)])
            elif name == "patient_id":
                options.append([str(clinic["patient"].pk)])
            elif kind == "uuid" or name == "public_id":
                options.append(clinic["uuids"])
            elif kind in {"int", ""}:
                options.append([str(pk) for pk in clinic["ids"]])
            else:
                options.append([])
        template = re.sub(r"<(?:\w+:)?\w+>|\(\?P<\w+>[^)]*\)", "{}", clean)
        for values in itertools.product(*options):
            yield "/" + template.format(*values)
        if not names:
            query = f"?patient={clinic['patient'].pk}&days=90&month={timezone.localdate():%Y-%m}&status=all&search={quote(NAME)}"
            yield "/" + clean + query


def read_everything(client, clinic):
    """Só 200 interessa: rota que recusa, pede parâmetro ou não aceita GET não vaza."""

    client.raise_request_exception = False
    for address in addresses(clinic):
        response = client.get(address)
        if response.status_code != 200:
            continue
        body = b"".join(response.streaming_content) if response.streaming else response.content
        response.close()
        yield address, body.decode("utf-8", errors="ignore")


def leaks(client, clinic, *marks):
    return sorted(
        {f"{address} -> {mark}" for address, body in read_everything(client, clinic) for mark in marks if mark in body}
    )


def member(clinic, role, slug):
    """O papel antigo do usuário fica no padrão (terapeuta): quem manda é o cargo na clínica."""

    user = make_user(f"{slug}.varredura@example.test", f"Pessoa {slug}")
    add_member(clinic["organization"], user, role, default=True)
    return client_for(user, clinic["organization"])


@pytest.fixture(autouse=True)
def _no_limits():
    cache.clear()


@pytest.fixture(autouse=True)
def _clinic_context(monkeypatch):
    """``force_authenticate`` pula a autenticação que define a clínica ativa; aqui ela vale."""

    def authenticate(self, request):
        required = not request.path.startswith(TenantSubscriptionJWTAuthentication.OPTIONAL_TENANT_PREFIXES)
        resolve_request_organization(request=request, user=self.force_user, required=required)
        return self.force_user, self.force_token

    monkeypatch.setattr(ForcedAuthentication, "authenticate", authenticate)


def test_scan_really_finds_the_marks(clinic):
    """Sem isto, uma varredura quebrada passaria em silêncio."""

    found = leaks(client_for(clinic["owner"], clinic["organization"]), clinic, *MARKS)
    for mark in (RECORD, CONFIDENTIAL, MONEY, ANSWER, ISSUED):
        assert sum(mark in item for item in found) >= 2, (mark, found)
    # Os downloads de arquivo também entram na varredura.
    for route in ("/records/exports/", "/attachments/", "/invoices/"):
        assert any(route in item and "/download" in item or route in item and "/file/" in item for item in found), (
            route,
            found,
        )


@pytest.mark.parametrize("role", [Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER])
def test_records_never_reach_administrative_roles(clinic, role):
    assert leaks(member(clinic, role, "adm"), clinic, RECORD, CONFIDENTIAL, PERSONAL, ANSWER, ISSUED) == []


@pytest.mark.parametrize("role", [Role.RECEPTIONIST, Role.VIEWER])
def test_finances_only_for_who_can_see_them(clinic, role):
    assert leaks(member(clinic, role, "sem-fin"), clinic, MONEY) == []


def test_therapist_does_not_see_the_patients_of_others(clinic):
    assert leaks(member(clinic, Role.THERAPIST, "outro"), clinic, *MARKS) == []


def test_confidential_is_only_for_the_author(clinic):
    assert leaks(member(clinic, Role.ADMIN, "admin"), clinic, CONFIDENTIAL) == []


@pytest.mark.parametrize("role", [Role.OWNER, Role.ADMIN, Role.THERAPIST, Role.VIEWER])
def test_other_clinics_see_nothing(clinic, role):
    stranger = make_user("fora.varredura@example.test", "Pessoa de fora")
    other = make_organization(stranger, "outra-varredura")
    OrganizationMembership.objects.filter(organization=other).update(role=role)
    assert leaks(client_for(stranger, other), clinic, *MARKS) == []


def test_revoked_member_sees_nothing(clinic):
    client = member(clinic, Role.ADMIN, "revogado")
    OrganizationMembership.objects.filter(user__email="revogado.varredura@example.test").update(status="revoked")
    assert leaks(client, clinic, *MARKS) == []


@pytest.mark.parametrize("role", [Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER])
def test_preview_never_fills_the_patient_for_administrative_roles(clinic, role):
    """Prévia é POST, fora da varredura: com paciente, mostraria CPF e nascimento."""

    client = member(clinic, role, "previa")
    url = f"/api/v1/documents/templates/{clinic['template'].public_id}/preview/"
    response = client.post(url, {"patient_id": clinic["patient"].pk}, format="json")
    assert response.status_code == 403
    assert "529.982" not in response.content.decode()
    # O modelo em si, com dados de exemplo, continua aberto a quem vê documentos.
    assert client.post(url, {}, format="json").status_code == (200 if role == Role.VIEWER else 403)


def test_owner_of_the_template_sees_the_patient_in_the_preview(clinic):
    client = client_for(clinic["owner"], clinic["organization"])
    url = f"/api/v1/documents/templates/{clinic['template'].public_id}/preview/"
    assert "529.982" in client.post(url, {"patient_id": clinic["patient"].pk}, format="json").content.decode()


def test_owning_the_form_does_not_show_the_answers_of_a_colleague(clinic):
    client = member(clinic, Role.THERAPIST, "dono-form")
    therapist = User.objects.get(email="dono-form.varredura@example.test")
    TherapeuticForm.objects.filter(pk=clinic["form"].pk).update(owner=therapist)
    url = f"/api/v1/forms/{clinic['form'].pk}/submissions/"
    assert client.get(url).json()["count"] == 0
    assert client_for(clinic["owner"], clinic["organization"]).get(url).json()["count"] == 1
    FormSubmission.objects.update(professional=therapist)
    assert client.get(url).json()["count"] == 1
