"""Etapa 3 (dados fictícios): formulários por link, exportação e "Configure sua clínica"."""

from __future__ import annotations

import io
import json
import zipfile
from datetime import timedelta

import pytest
from django.utils import timezone

from apps.audit.models import AuditLog
from apps.communications.models import Communication, InAppNotification, PublicCommunicationActionToken
from apps.communications.services.public_actions import public_action_context, submit_public_form
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.documents.models import DocumentTemplate
from apps.finances.models import FinancialTransaction
from apps.forms.models import FormField, FormSubmission, FormTemplate, TherapeuticForm
from apps.organizations.models import ClinicProfile, OrganizationMembership
from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.scheduling.models import Appointment
from apps.users.models import User

pytestmark = pytest.mark.django_db
Role = OrganizationMembership.Role


@pytest.fixture
def team():
    owner = make_user("dona.etapa3@example.test", "Dona Fictícia")
    org = make_organization(owner, "clinica-etapa-3")
    OrganizationMembership.objects.filter(organization=org, user=owner).update(role=Role.OWNER)
    people = {"owner": owner}
    for role in (Role.ADMIN, Role.THERAPIST, Role.RECEPTIONIST, Role.FINANCE, Role.VIEWER):
        user = make_user(f"{role}.etapa3@example.test", f"Pessoa {role}")
        add_member(org, user, role, default=True)
        people[str(role)] = user
    patient = make_patient(org, people["therapist"], "Paciente Fictício")
    return {"org": org, "patient": patient, "forms": f"/api/v1/forms/patients/{patient.pk}/", **people}


def api(team, who):
    return client_for(team[who], team["org"])


def make_form(team, owner="therapist", name="Anamnese fictícia"):
    user = team[owner]
    form = TherapeuticForm.objects.create(
        organization=team["org"], owner=user, created_by=user, updated_by=user, name=name
    )
    FormField.objects.create(form=form, type="heading", label="Sobre você", order=1)
    FormField.objects.create(form=form, type="short_text", label="Como dorme?", required=True, order=2)
    return form


def send(team, who="therapist", **payload):
    return api(team, who).post(team["forms"], payload, format="json")


def token_of(path):
    return path.rsplit("/", 1)[1]


# --- Enviar formulário ----------------------------------------------------------------


def test_therapist_sends_form_and_reads_the_answer(team):
    form = make_form(team)
    sent = send(team, form=form.pk)
    assert sent.status_code == 201, sent.content
    assert sent.json()["path"].startswith("/comunicacoes/acao/") and sent["Cache-Control"].startswith("no-store")
    raw = token_of(sent.json()["path"])
    assert not PublicCommunicationActionToken.objects.filter(token_hash=raw).exists()

    question = form.fields.get(type="short_text")
    context = public_action_context(raw)
    assert context["form"]["name"] == form.name and context["clinic_name"] == team["org"].name
    submit_public_form(raw, {str(question.pk): "Durmo bem"})
    assert public_action_context(raw) is None

    listing = api(team, "therapist").get(team["forms"]).json()
    item = listing["submissions"][0]
    assert item["status"] == "submitted" and "answers" not in item
    detail = api(team, "therapist").get(f"{team['forms']}{item['id']}/").json()
    assert [row["value"] for row in detail["answers"] if row["type"] != "heading"] == ["Durmo bem"]
    assert AuditLog.objects.filter(action="VIEW", object_repr__contains="Respostas do formulário").exists()
    notice = InAppNotification.objects.get(title="Formulário respondido")
    assert notice.recipient == team["therapist"]
    # Quem enviou vê o formulário na lista: o aviso abre o painel de respostas dele.
    assert notice.internal_url == f"/dashboard/formularios?respostas={form.pk}"


def test_sending_twice_reuses_the_pending_submission_and_both_links_work(team):
    form = make_form(team)
    first, second = send(team, form=form.pk).json(), send(team, form=form.pk).json()
    assert first["id"] == second["id"] and not first["reused"] and second["reused"]
    assert first["path"] != second["path"]
    assert public_action_context(token_of(first["path"])) and public_action_context(token_of(second["path"]))
    submit_public_form(token_of(second["path"]), {str(form.fields.get(type="short_text").pk): "Bem"})
    assert public_action_context(token_of(first["path"])) is None
    # Respondido, um novo envio começa do zero.
    assert send(team, form=form.pk).json()["id"] != first["id"]


def test_send_from_system_template_creates_the_form_once(team):
    template = FormTemplate.objects.get(scale_key="phq9")
    sent = send(team, template=template.pk)
    assert sent.status_code == 201, sent.content
    form = FormSubmission.objects.get(pk=sent.json()["id"]).form
    assert form.source_template == template and form.fields.filter(type="radio").count() == 9
    listing = api(team, "therapist").get(team["forms"]).json()
    assert "Evolução" not in [item["category"] for item in listing["templates"]]
    if form.owner == team["therapist"]:
        assert template.pk not in [item["id"] for item in listing["templates"]]


def test_cancel_stops_the_link(team):
    sent = send(team, form=make_form(team).pk).json()
    url = f"{team['forms']}{sent['id']}/"
    assert api(team, "therapist").post(f"{url}cancel/").status_code == 200
    assert public_action_context(token_of(sent["path"])) is None
    assert api(team, "therapist").get(team["forms"]).json()["submissions"] == []
    assert api(team, "therapist").post(f"{url}link/").status_code == 404


def test_answered_form_gets_no_new_link_and_cannot_be_cancelled(team):
    form = make_form(team)
    sent = send(team, form=form.pk).json()
    submit_public_form(token_of(sent["path"]), {str(form.fields.get(type="short_text").pk): "Bem"})
    for action in ("link", "cancel"):
        assert api(team, "therapist").post(f"{team['forms']}{sent['id']}/{action}/").status_code == 400
    assert api(team, "therapist").post(f"{team['forms']}{sent['id']}/email/").status_code == 409


@pytest.mark.parametrize("who", ["receptionist", "finance", "viewer"])
def test_roles_without_records_access_are_denied(team, who):
    form = make_form(team)
    assert api(team, who).get(team["forms"]).status_code == 403
    assert send(team, who, form=form.pk).status_code == 403
    assert not FormSubmission.objects.exists()


def test_other_therapist_and_other_clinic_are_denied(team):
    form = make_form(team)
    sent = send(team, form=form.pk).json()
    colleague = make_user("colega.etapa3@example.test", "Colega Fictícia")
    add_member(team["org"], colleague, Role.THERAPIST, default=True)
    stranger = make_user("fora.etapa3@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-etapa-3")
    for client in (client_for(colleague, team["org"]), client_for(stranger, other)):
        assert client.get(team["forms"]).status_code in {403, 404}
        assert client.get(f"{team['forms']}{sent['id']}/").status_code in {403, 404}
        assert client.post(team["forms"], {"form": form.pk}, format="json").status_code in {403, 404}
        assert client.post(f"{team['forms']}{sent['id']}/link/").status_code in {403, 404}


def test_therapist_cannot_send_a_form_that_is_not_theirs(team):
    assert send(team, form=make_form(team, "owner").pk).status_code == 404
    # Um envio de outro paciente também não abre pela rota deste.
    other = make_patient(team["org"], team["therapist"], "Outra Pessoa Fictícia")
    form = make_form(team)
    sent = api(team, "therapist").post(f"/api/v1/forms/patients/{other.pk}/", {"form": form.pk}, format="json")
    assert api(team, "therapist").get(f"{team['forms']}{sent.json()['id']}/").status_code == 404


def test_form_without_questions_and_invalid_payloads_are_refused(team):
    empty = TherapeuticForm.objects.create(
        organization=team["org"], owner=team["therapist"], created_by=team["therapist"],
        updated_by=team["therapist"], name="Vazio",
    )
    assert send(team, form=empty.pk).status_code == 400
    assert send(team).status_code == 400
    assert send(team, form=empty.pk, template=1).status_code == 400


def test_email_without_address_is_refused(team):
    Patient.objects.filter(pk=team["patient"].pk).update(email="")
    sent = send(team, form=make_form(team).pk).json()
    response = api(team, "therapist").post(f"{team['forms']}{sent['id']}/email/")
    assert response.status_code == 409 and "e-mail" in json.dumps(response.json(), ensure_ascii=False)
    assert not Communication.objects.filter(source_event="form.sent").exists()


# --- Exportar dados -------------------------------------------------------------------


def export(team, who, sections, patient=None):
    patient = patient or team["patient"]
    return api(team, who).post(f"/api/v1/patients/{patient.pk}/export-data/", {"sections": sections}, format="json")


def read_zip(response):
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    return (
        json.loads(archive.read("dados-do-paciente.json")),
        archive.read("dados-do-paciente.html").decode(),
    )


@pytest.fixture
def history(team):
    start = timezone.now() - timedelta(days=3)
    for who in ("therapist", "owner"):
        Appointment.objects.create(
            organization=team["org"], patient=team["patient"], therapist=team[who],
            start_time=start, end_time=start + timedelta(minutes=50), session_value=100,
        )
        FinancialTransaction.objects.create(
            organization=team["org"], patient=team["patient"], therapist=team[who],
            transaction_type="income", amount=100, description=f"Sessão de {who}",
        )
    for text, secret, author in (("Sessão comum", False, "therapist"), ("Segredo da dona", True, "owner")):
        Evolution.objects.create(
            organization=team["org"], patient=team["patient"], content=text, is_confidential=secret,
            session_date=timezone.localdate(), created_by=team[author],
        )
    return team


def test_owner_exports_everything_the_role_can_see(history, django_capture_on_commit_callbacks):
    Patient.objects.filter(pk=history["patient"].pk).update(
        full_name="<script>alert(1)</script>", address={"city": "Cidade Fictícia"}, notes="Observação fictícia"
    )
    with django_capture_on_commit_callbacks(execute=True):
        response = export(history, "owner", ["profile", "agenda", "finances", "records"])
    assert response.status_code == 200
    assert response["Content-Type"] == "application/zip" and response["Cache-Control"].startswith("no-store")
    assert "script" not in response["Content-Disposition"]
    data, page = read_zip(response)
    assert data["Cadastro"][0]["Cidade"] == "Cidade Fictícia"
    assert len(data["Agenda"]) == 2 and len(data["Financeiro"]) == 2
    # A dona vê a evolução confidencial que ela mesma escreveu.
    assert {row["Registro"] for row in data["Evoluções"]} == {"Sessão comum", "Segredo da dona"}
    assert "<script>" not in page and "&lt;script&gt;" in page
    log = AuditLog.objects.filter(action="EXPORT").latest("pk")
    assert "Dados do paciente" in log.object_repr and "Fictícia" not in log.object_repr


def test_therapist_exports_only_own_rows_and_no_confidential_from_others(history):
    data, _ = read_zip(export(history, "therapist", ["agenda", "finances", "records"]))
    assert len(data["Agenda"]) == 1 and [row["Descrição"] for row in data["Financeiro"]] == ["Sessão de therapist"]
    assert [row["Registro"] for row in data["Evoluções"]] == ["Sessão comum"]
    assert "Cadastro" not in data


@pytest.mark.parametrize("who", ["receptionist", "finance", "viewer"])
def test_roles_without_patient_management_cannot_export(history, who, django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks(execute=True):
        assert export(history, who, ["profile"]).status_code == 403
    assert not AuditLog.objects.filter(action="EXPORT").exists()


def test_linked_professional_who_does_not_manage_cannot_export(history):
    colleague = make_user("vinculada.etapa3@example.test", "Vinculada Fictícia")
    add_member(history["org"], colleague, Role.THERAPIST, default=True)
    url = f"/api/v1/patients/{history['patient'].pk}/export-data/"
    client = client_for(colleague, history["org"])
    assert client.post(url, {"sections": ["profile"]}, format="json").status_code == 404
    history["patient"].professional_links.create(professional=colleague, assigned_by=history["owner"])
    assert client.post(url, {"sections": ["profile"]}, format="json").status_code == 403


def test_other_clinic_cannot_export(history):
    stranger = make_user("fora.export@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-export")
    url = f"/api/v1/patients/{history['patient'].pk}/export-data/"
    assert client_for(stranger, other).post(url, {"sections": ["profile"]}, format="json").status_code == 404


def test_export_validates_sections_and_accepts_archived_patient(history):
    assert export(history, "owner", []).status_code == 400
    assert export(history, "owner", ["tudo"]).status_code == 400
    history["patient"].soft_delete()
    assert export(history, "owner", ["profile"]).status_code == 200


def test_nothing_is_stored_after_the_export(history):
    from apps.records.models import ClinicalExport

    export(history, "owner", ["profile", "records"])
    assert not ClinicalExport.objects.exists()


# --- Lista de profissionais -----------------------------------------------------------


def test_professional_list_never_shows_another_clinic(team):
    stranger = make_user("terapeuta.fora@example.test", "Terapeuta de Fora")
    User.objects.filter(pk=stranger.pk).update(role=User.Role.THERAPIST)
    make_organization(stranger, "clinica-de-fora")
    User.objects.filter(pk=team["therapist"].pk).update(role=User.Role.THERAPIST)
    User.objects.filter(pk=team["receptionist"].pk).update(role=User.Role.SECRETARY)
    team["receptionist"].refresh_from_db()
    ids = [item["id"] for item in api(team, "receptionist").get("/api/v1/patients/professionals/").json()]
    assert team["therapist"].pk in ids and stranger.pk not in ids


# --- Configure sua clínica ------------------------------------------------------------


def setup_url(team):
    return f"/api/v1/organizations/{team['org'].pk}/clinic/setup/"


def steps(team):
    data = api(team, "owner").get(setup_url(team)).json()
    return {step["id"]: step for step in data["steps"]}, data


def test_setup_reflects_what_exists(team):
    current, data = steps(team)
    assert data["total"] == 6 and not data["dismissed"]
    assert current["patients"]["current"] == 1 and not current["patients"]["done"]
    assert current["clinic"]["missing"] == ["logo", "telefone", "endereço"] or not current["clinic"]["done"]

    for index in range(4):
        make_patient(team["org"], team["therapist"], f"Paciente Fictício {index}")
    start = timezone.now() + timedelta(days=1)
    for index in range(3):
        Appointment.objects.create(
            organization=team["org"], patient=team["patient"], therapist=team["therapist"], session_value=100,
            start_time=start + timedelta(days=index), end_time=start + timedelta(days=index, minutes=50),
        )
    team["org"].phone = "11900000000"
    team["org"].save()
    ClinicProfile.objects.create(
        organization=team["org"], logo="practice-logos/ficticio.png", pix_key="ficticia@example.test",
        pix_key_type="email", address={"street": "Rua Fictícia", "city": "São Paulo"},
    )
    DocumentTemplate.objects.create(
        organization=team["org"], owner=team["owner"], created_by=team["owner"], updated_by=team["owner"],
        name="Declaração fictícia", category="declaracao", document_type=DocumentTemplate.DocumentType.values[0],
        content="Texto",
    )
    current, data = steps(team)
    assert data["done"] == 5 and not current["invoice"]["done"]
    assert "pix" not in json.dumps(data) and "ficticia@example.test" not in json.dumps(data)


def test_cancelled_sessions_do_not_count(team):
    start = timezone.now() + timedelta(days=1)
    for index in range(3):
        Appointment.objects.create(
            organization=team["org"], patient=team["patient"], therapist=team["therapist"], session_value=100,
            start_time=start + timedelta(days=index), end_time=start + timedelta(days=index, minutes=50),
            status=Appointment.Status.CANCELLED,
        )
    assert steps(team)[0]["agenda"]["current"] == 0


def test_skip_invoice_and_dismiss_are_reversible_and_independent(team):
    client = api(team, "owner")
    client.patch(setup_url(team), {"does_not_issue_invoices": True}, format="json")
    current, data = steps(team)
    assert current["invoice"] == {"id": "invoice", "done": True, "skipped": True} and not data["dismissed"]
    assert client.patch(setup_url(team), {"dismissed": True}, format="json").json()["dismissed"]
    assert steps(team)[0]["invoice"]["skipped"]
    # Dispensar vale para toda a gestão, não só para quem clicou.
    assert api(team, "admin").get(setup_url(team)).json()["dismissed"]
    client.patch(setup_url(team), {"dismissed": False, "does_not_issue_invoices": False}, format="json")
    current, data = steps(team)
    assert not data["dismissed"] and not current["invoice"]["done"]


@pytest.mark.parametrize("who", ["therapist", "receptionist", "finance", "viewer"])
def test_setup_is_for_management_only(team, who):
    assert api(team, who).get(setup_url(team)).status_code == 403
    assert api(team, who).patch(setup_url(team), {"dismissed": True}, format="json").status_code == 403


def test_setup_of_another_clinic_is_hidden_and_not_counted(team):
    stranger = make_user("fora.setup@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-setup")
    OrganizationMembership.objects.filter(organization=other, user=stranger).update(role=Role.OWNER)
    make_patient(other, stranger, "Paciente de Fora")
    assert client_for(stranger, other).get(setup_url(team)).status_code in {403, 404}
    assert steps(team)[0]["patients"]["current"] == 1
