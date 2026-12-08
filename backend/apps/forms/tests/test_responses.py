"""Painel de respostas: abas, contagens, revisada e quem enxerga (dados fictícios)."""

from __future__ import annotations

import pytest

from apps.audit.models import AuditLog
from apps.communications.models import Communication, InAppNotification
from apps.communications.services.public_actions import submit_public_form
from apps.communications.tests.test_system_notifications import make_patient
from apps.forms.models import FormSubmission
from apps.organizations.tests import test_patient_forms_setup as setup
from apps.organizations.tests.test_patient_forms_setup import api, make_form, send, token_of

team = setup.team  # fixture compartilhada com os testes de envio ao paciente

pytestmark = pytest.mark.django_db


def responses(team, form, who="therapist", tab="new"):
    return api(team, who).get(f"/api/v1/forms/{form.pk}/responses/", {"tab": tab})


def answered(team, form, patient=None):
    """Envia o formulário e o paciente responde pelo link."""

    payload = {"form": form.pk}
    client = api(team, "therapist")
    url = f"/api/v1/forms/patients/{(patient or team['patient']).pk}/"
    sent = client.post(url, payload, format="json")
    assert sent.status_code == 201, sent.content
    question = form.fields.get(type="short_text")
    submit_public_form(token_of(sent.json()["path"]), {str(question.pk): "Durmo bem"})
    return FormSubmission.objects.get(pk=sent.json()["id"])


def review(team, submission, reviewed=True, who="therapist"):
    url = f"/api/v1/forms/patients/{submission.patient_id}/{submission.pk}/review/"
    return api(team, who).post(url, {"reviewed": reviewed}, format="json")


def test_answer_shows_up_as_new_with_patient_and_counts(team):
    form = make_form(team)
    submission = answered(team, form)

    data = responses(team, form).json()
    assert data["counts"] == {"new": 1, "reviewed": 0, "waiting": 0}
    row = data["results"][0]
    assert row["id"] == submission.pk and row["patient"] == {"id": team["patient"].pk, "name": "Paciente Fictício"}
    assert row["submitted_at"] and row["reviewed_at"] is None
    listed = api(team, "therapist").get("/api/v1/forms/").json()["results"][0]
    assert (listed["new_count"], listed["answered_count"], listed["waiting_count"]) == (1, 1, 0)
    notice = InAppNotification.objects.get(title="Formulário respondido")
    assert notice.internal_url == f"/dashboard/formularios?respostas={form.pk}"


def test_marking_reviewed_moves_the_answer_and_back_without_new_messages(team, django_capture_on_commit_callbacks):
    form = make_form(team)
    submission = answered(team, form)
    notices = InAppNotification.objects.count()
    messages = Communication.objects.count()

    with django_capture_on_commit_callbacks(execute=True):
        done = review(team, submission)
    assert done.status_code == 200, done.content
    assert done.json()["status"] == "reviewed" and done.json()["reviewed_at"]
    submission.refresh_from_db()
    assert submission.reviewed_by == team["therapist"]
    assert responses(team, form).json()["counts"] == {"new": 0, "reviewed": 1, "waiting": 0}
    row = responses(team, form, tab="reviewed").json()["results"][0]
    assert row["reviewed_by"] == "Pessoa therapist"
    assert AuditLog.objects.filter(object_repr__contains="marcadas como revisadas").exists()

    with django_capture_on_commit_callbacks(execute=True):
        back = review(team, submission, reviewed=False)
    assert back.json()["status"] == "submitted" and back.json()["reviewed_at"] is None
    assert responses(team, form).json()["counts"]["new"] == 1
    # Voltar para "nova" não é uma resposta nova: nada sai para o paciente nem para o sino.
    assert InAppNotification.objects.count() == notices
    assert Communication.objects.count() == messages


def test_waiting_tab_lists_sent_links_and_hides_cancelled(team):
    form = make_form(team)
    first = send(team, form=form.pk).json()
    other = make_patient(team["org"], team["therapist"], "Outra Paciente Fictícia")
    second = api(team, "therapist").post(f"/api/v1/forms/patients/{other.pk}/", {"form": form.pk}, format="json")
    api(team, "therapist").post(f"/api/v1/forms/patients/{other.pk}/{second.json()['id']}/cancel/")

    data = responses(team, form, tab="waiting").json()
    assert data["counts"]["waiting"] == 1
    assert [row["id"] for row in data["results"]] == [first["id"]]
    assert data["results"][0]["link_expires_at"]


def test_only_answered_forms_can_be_reviewed(team):
    form = make_form(team)
    pending = send(team, form=form.pk).json()
    url = f"/api/v1/forms/patients/{team['patient'].pk}/{pending['id']}/review/"
    refused = api(team, "therapist").post(url, {"reviewed": True}, format="json")
    assert refused.status_code == 400


@pytest.mark.parametrize("who", ["receptionist", "finance", "viewer"])
def test_administrative_roles_do_not_see_answers(team, who):
    form = make_form(team)
    answered(team, form)
    assert responses(team, form, who=who).status_code in (403, 404)


def test_owner_sees_the_clinic_answers_and_bad_tab_is_rejected(team):
    form = make_form(team)
    answered(team, form)
    assert responses(team, form, who="owner").json()["counts"]["new"] == 1
    assert responses(team, form, tab="tudo").status_code == 400


def test_answers_of_patients_outside_the_record_access_are_hidden(team):
    """Dono vê tudo; um terapeuta não enxerga paciente de colega nem em formulário dele."""

    form = make_form(team, owner="owner", name="Formulário da clínica")
    colleague_patient = make_patient(team["org"], team["owner"], "Paciente de Outra Pessoa")
    client = api(team, "owner")
    sent = client.post(f"/api/v1/forms/patients/{colleague_patient.pk}/", {"form": form.pk}, format="json")
    assert sent.status_code == 201, sent.content
    question = form.fields.get(type="short_text")
    submit_public_form(token_of(sent.json()["path"]), {str(question.pk): "Resposta fictícia"})

    assert responses(team, form, who="owner").json()["counts"]["new"] == 1
    # O formulário é da dona; o terapeuta nem o vê na lista.
    assert responses(team, form, who="therapist").status_code == 404
    submission = FormSubmission.objects.get(pk=sent.json()["id"])
    assert review(team, submission, who="therapist").status_code in (403, 404)
