"""Tarefas de casa: do prontuário ao portal e de volta (dados fictícios)."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.models import Communication, InAppNotification, PatientPortalAccess
from apps.communications.services.patient_portal import overview
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.organizations.models import OrganizationMembership
from apps.records.models import Evolution, PatientTask

pytestmark = pytest.mark.django_db

PORTAL = "/api/v1/public/communications/portal/task/"
Role = OrganizationMembership.Role


def build(slug: str) -> dict:
    therapist = make_user(f"terapeuta.{slug}@example.test", "Ana Terapeuta")
    therapist.email_verified_at = timezone.now()
    therapist.save()
    organization = make_organization(therapist, slug)
    patient = make_patient(organization, therapist)
    patient.email = f"paciente.{slug}@example.test"
    patient.save()
    return {"therapist": therapist, "organization": organization, "patient": patient}


@pytest.fixture
def clinic():
    return build("tarefas")


def tasks_url(patient) -> str:
    return f"/api/v1/records/patients/{patient.pk}/tasks/"


def send(clinic, **data):
    client = client_for(clinic["therapist"], clinic["organization"])
    payload = {"title": "Diário fictício", "instructions": "Anote um momento por dia.", **data}
    return client.post(tasks_url(clinic["patient"]), payload, format="json")


def portal(patient):
    session, raw = PatientPortalAccess.issue(
        patient=patient, kind=PatientPortalAccess.Kind.SESSION, ttl=timedelta(hours=1)
    )
    client = APIClient()
    client.credentials(HTTP_X_PORTAL_SESSION=raw)
    return session, client


def answer(client, task_id, **data):
    return client.post(PORTAL, {"id": task_id, "done": True, "comment": "", **data}, format="json")


def test_task_goes_to_the_portal_and_the_answer_comes_back(clinic, django_capture_on_commit_callbacks):
    due = timezone.localdate() + timedelta(days=7)
    created = send(clinic, due_date=due.isoformat())
    assert created.status_code == 201, created.data
    session, client = portal(clinic["patient"])
    [shown] = overview(session)["tasks"]
    assert (shown["title"], shown["instructions"], shown["due_date"], shown["done"]) == (
        "Diário fictício", "Anote um momento por dia.", due, False,
    )

    with django_capture_on_commit_callbacks(execute=True):
        assert answer(client, shown["id"], comment="Consegui quatro dias.").status_code == 200

    [row] = client_for(clinic["therapist"], clinic["organization"]).get(tasks_url(clinic["patient"])).data
    assert (row["status"], row["comment"]) == ("done", "Consegui quatro dias.")
    notice = InAppNotification.objects.get(recipient=clinic["therapist"], title="Tarefa respondida")
    assert "quatro dias" not in notice.message and clinic["patient"].full_name not in notice.message
    # A resposta não vira evolução sozinha.
    assert not Evolution.objects.exists()


def test_email_only_says_there_is_something_new(clinic):
    assert send(clinic).data["email_problem"] == ""

    message = Communication.objects.get()
    assert "/portal" in message.body
    assert "Diário" not in message.body + message.subject
    assert "Anote" not in message.body


def test_patient_without_email_still_gets_the_task_and_the_team_is_told(clinic):
    clinic["patient"].email = ""
    clinic["patient"].save()

    response = send(clinic)

    assert response.status_code == 201
    assert "e-mail" in response.data["email_problem"]
    assert PatientTask.objects.count() == 1


def test_team_can_choose_not_to_send_an_email(clinic):
    assert send(clinic, notify=False).status_code == 201
    assert not Communication.objects.exists()


def test_answer_can_be_corrected_and_undone(clinic):
    task_id = send(clinic).data["id"]
    _, client = portal(clinic["patient"])
    answer(client, task_id, comment="Primeira versão.")
    answer(client, task_id, done=False, comment="Ainda não terminei.")

    task = PatientTask.objects.get()
    assert (task.status, task.done_at, task.comment) == ("open", None, "Ainda não terminei.")


def test_same_answer_twice_notifies_once(clinic, django_capture_on_commit_callbacks):
    task_id = send(clinic).data["id"]
    _, client = portal(clinic["patient"])
    with django_capture_on_commit_callbacks(execute=True):
        answer(client, task_id)
        answer(client, task_id)
    assert InAppNotification.objects.filter(title="Tarefa respondida").count() == 1


def test_archived_task_leaves_the_portal_but_stays_in_the_record(clinic):
    task_id = send(clinic).data["id"]
    therapist = client_for(clinic["therapist"], clinic["organization"])
    assert therapist.delete(f"/api/v1/records/tasks/{task_id}/").status_code == 204

    session, client = portal(clinic["patient"])
    assert overview(session)["tasks"] == []
    assert answer(client, task_id).status_code == 400
    assert therapist.get(tasks_url(clinic["patient"])).data[0]["status"] == "archived"


def test_old_finished_task_leaves_the_portal(clinic):
    task_id = send(clinic).data["id"]
    session, client = portal(clinic["patient"])
    answer(client, task_id)
    assert len(overview(session)["tasks"]) == 1

    PatientTask.objects.update(done_at=timezone.now() - timedelta(days=31))
    assert overview(session)["tasks"] == []


@pytest.mark.parametrize("data", [{"title": " "}, {"title": "x" * 161}, {"due_date": "2020-01-01"}])
def test_invalid_task_is_refused(clinic, data):
    assert send(clinic, **data).status_code == 400
    assert not PatientTask.objects.exists()


def test_another_patient_cannot_see_or_answer(clinic):
    task_id = send(clinic).data["id"]
    colleague_patient = make_patient(clinic["organization"], clinic["therapist"], cpf="111.444.777-35")
    for other in (colleague_patient, build("vizinha")["patient"]):
        session, client = portal(other)
        assert overview(session)["tasks"] == []
        assert answer(client, task_id).status_code == 400
    assert PatientTask.objects.get().status == "open"


def test_portal_needs_a_session(clinic):
    task_id = send(clinic).data["id"]
    assert answer(APIClient(), task_id).status_code == 401


def test_only_who_opens_the_record_handles_tasks(clinic):
    task_id = send(clinic).data["id"]
    people = [("recepcao.tarefas@example.test", Role.RECEPTIONIST), ("colega.tarefas@example.test", Role.THERAPIST)]
    clients = []
    for email, role in people:
        user = make_user(email, "Pessoa Fictícia")
        add_member(clinic["organization"], user, role, default=True)
        clients.append(client_for(user, clinic["organization"]))
    neighbor = build("outra")
    clients.append(client_for(neighbor["therapist"], neighbor["organization"]))

    for client in clients:
        url = tasks_url(clinic["patient"])
        assert client.get(url).status_code in {403, 404}
        assert client.post(url, {"title": "Fictícia"}, format="json").status_code in {403, 404}
        assert client.delete(f"/api/v1/records/tasks/{task_id}/").status_code in {403, 404}
    assert PatientTask.objects.get().status == "open"


def test_text_is_encrypted_at_rest(clinic):
    from django.db import connection

    task_id = send(clinic).data["id"]
    _, client = portal(clinic["patient"])
    answer(client, task_id, comment="Comentário reservado")
    with connection.cursor() as cursor:
        cursor.execute("SELECT * FROM records_patienttask")
        row = str(cursor.fetchone())
    for text in ("Diário fictício", "Anote um momento", "Comentário reservado"):
        assert text not in row
