# ruff: noqa: F811 - a fixture "clinic" vem do módulo de notificações e é usada como parâmetro.
"""Formulário respondido pelo paciente: edição sem perda, conferência e contagem. Dados fictícios."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.services.public_actions import issue_form_access_link
from apps.communications.tests.test_system_notifications import (  # noqa: F401 - fixture
    add_member,
    client_for,
    clinic,
    make_user,
)
from apps.forms.models import FormField, FormSubmission, FormTemplate, TherapeuticForm
from apps.forms.services.answers import FormAnswerError, clean_answer, is_empty
from apps.forms.services.patient_forms import submission_answers
from apps.forms.services.scales import SCALES
from apps.organizations.models import OrganizationMembership

pytestmark = pytest.mark.django_db
PUBLIC = "/api/v1/public/communications/actions/"
Role = OrganizationMembership.Role


@pytest.fixture(autouse=True)
def _no_limits():
    cache.clear()


def question(kind="short_text", label="Como você está?", **extra):
    return {"type": kind, "label": label, "config": extra.pop("config", {}), **extra}


@pytest.fixture
def desk(clinic):
    return client_for(clinic["therapist"], clinic["organization"])


@pytest.fixture
def form(desk):
    fields = [
        question("heading", "Parte 1"),
        question(label="Como você está?"),
        question("radio", "Dorme bem?", config={"options": ["Sim", "Não"]}, required=True),
    ]
    response = desk.post("/api/v1/forms/", {"name": "Formulário fictício", "category": "outro", "fields": fields}, format="json")
    assert response.status_code == 201, response.content
    return TherapeuticForm.objects.get(pk=response.json()["id"])


def send(clinic, form):
    submission = FormSubmission.objects.create(
        organization=clinic["organization"],
        form=form,
        owner=clinic["therapist"],
        professional=clinic["therapist"],
        patient=clinic["patient"],
    )
    link = issue_form_access_link(clinic["therapist"], clinic["patient"], submission)
    return submission, link.rsplit("/", 1)[1]


def answer(token, answers):
    return APIClient().post(f"{PUBLIC}{token}/form-submit/", {"answers": answers}, format="json")


def by_label(form, label):
    return form.fields.get(label=label, removed_at__isnull=True)


def save(desk, form, fields):
    response = desk.patch(f"/api/v1/forms/{form.pk}/", {"fields": fields}, format="json")
    assert response.status_code == 200, response.content
    return response.json()["fields"]


def load(desk, form):
    return desk.get(f"/api/v1/forms/{form.pk}/").json()["fields"]


# --- Editar sem perder respostas --------------------------------------------------------


def test_editing_keeps_the_same_questions(desk, form):
    before = load(desk, form)
    after = save(desk, form, [{**item, "help_text": "Novo texto"} for item in before])
    assert [item["id"] for item in after] == [item["id"] for item in before]
    assert {item["help_text"] for item in after} == {"Novo texto"}


def test_answered_form_can_be_edited_and_answers_survive(clinic, desk, form):
    submission, token = send(clinic, form)
    text, radio = by_label(form, "Como você está?"), by_label(form, "Dorme bem?")
    assert answer(token, {text.pk: "Bem", radio.pk: "Sim"}).status_code == 200

    fields = load(desk, form)
    # Remove a de texto, muda o enunciado da outra e acrescenta uma.
    edited = [fields[0], {**fields[2], "label": "Você dorme bem?"}, question(label="Pergunta nova")]
    after = save(desk, form, edited)
    assert [item["label"] for item in after] == ["Parte 1", "Você dorme bem?", "Pergunta nova"]
    assert load(desk, form) == after

    text.refresh_from_db()
    radio.refresh_from_db()
    assert text.removed_at and radio.removed_at and radio.label == "Dorme bem?"
    shown = {item["label"]: item["value"] for item in submission_answers(submission)}
    assert shown["Como você está?"] == "Bem" and shown["Dorme bem?"] == "Sim"


def test_cosmetic_change_does_not_split_an_answered_question(clinic, desk, form):
    _, token = send(clinic, form)
    radio = by_label(form, "Dorme bem?")
    answer(token, {radio.pk: "Não"})
    after = save(desk, form, [{**item, "required": False, "help_text": "Ajuda"} for item in reversed(load(desk, form))])
    assert radio.pk in {item["id"] for item in after}
    radio.refresh_from_db()
    assert radio.removed_at is None and radio.help_text == "Ajuda"


@pytest.mark.parametrize("change", [{"config": {"options": ["Sim", "Não", "Às vezes"]}}, {"type": "short_text", "config": {}}])
def test_changing_what_was_asked_creates_another_question(clinic, desk, form, change):
    _, token = send(clinic, form)
    radio = by_label(form, "Dorme bem?")
    answer(token, {radio.pk: "Não"})
    after = save(desk, form, [{**item, **change} if item["id"] == radio.pk else item for item in load(desk, form)])
    assert radio.pk not in {item["id"] for item in after}
    assert FormField.objects.get(pk=radio.pk).config["options"] == ["Sim", "Não"]


def test_question_never_answered_is_really_removed(desk, form):
    save(desk, form, load(desk, form)[:1])
    assert form.fields.count() == 1


def test_question_of_another_form_is_never_taken(clinic, desk, form):
    other = TherapeuticForm.objects.create(
        organization=clinic["organization"], owner=clinic["therapist"], name="Outro", created_by=clinic["therapist"], updated_by=clinic["therapist"]
    )
    foreign = FormField.objects.create(form=other, type="short_text", label="De outro", order=1)
    after = save(desk, form, [{**question(label="Tomada"), "id": foreign.pk}])
    foreign.refresh_from_db()
    assert foreign.form == other and foreign.label == "De outro" and after[0]["id"] != foreign.pk


def test_repeated_or_temporary_ids_become_new_questions(desk, form):
    first = load(desk, form)[0]
    after = save(desk, form, [first, {**first, "label": "Cópia"}, {**question(label="Nova"), "id": "tmp-1"}])
    assert len({item["id"] for item in after}) == 3 and after[0]["id"] == first["id"]


def test_copy_and_count_ignore_removed_questions(clinic, desk, form):
    _, token = send(clinic, form)
    answer(token, {by_label(form, "Dorme bem?").pk: "Sim"})
    fields = load(desk, form)
    save(desk, form, fields[:2])
    copy = desk.post(f"/api/v1/forms/{form.pk}/duplicate/").json()
    assert [item["label"] for item in copy["fields"]] == ["Parte 1", "Como você está?"]
    assert copy["fields_count"] == 1  # título não é pergunta


# --- Editar com o paciente respondendo --------------------------------------------------


def test_patient_with_the_page_open_does_not_lose_what_was_typed(clinic, desk, form):
    submission, token = send(clinic, form)
    text, radio = by_label(form, "Como você está?"), by_label(form, "Dorme bem?")
    save(desk, form, [item for item in load(desk, form) if item["id"] != text.pk])
    # A pergunta apagada chega na resposta: é ignorada, e o resto entra.
    assert answer(token, {text.pk: "Digitado antes", radio.pk: "Sim"}).status_code == 200
    submission.refresh_from_db()
    assert submission.status == "submitted" and submission.answers.get().value == "Sim"


def test_answer_to_a_question_removed_meanwhile_is_kept(clinic, desk, form):
    _, first = send(clinic, form)
    text, radio = by_label(form, "Como você está?"), by_label(form, "Dorme bem?")
    answer(first, {text.pk: "Bem", radio.pk: "Sim"})
    second, token = send(clinic, form)
    save(desk, form, [item for item in load(desk, form) if item["id"] != text.pk])
    assert text.pk not in {item["id"] for item in APIClient().get(f"{PUBLIC}{token}/").json()["form"]["fields"]}
    assert answer(token, {text.pk: "Melhor", radio.pk: "Sim"}).status_code == 200
    assert {item["label"]: item["value"] for item in submission_answers(second)}["Como você está?"] == "Melhor"


def test_new_required_question_is_pointed_out_and_nothing_is_saved(clinic, desk, form):
    submission, token = send(clinic, form)
    radio = by_label(form, "Dorme bem?")
    save(desk, form, [*load(desk, form), question(label="Obrigatória nova", required=True)])
    response = answer(token, {radio.pk: "Sim"})
    new = by_label(form, "Obrigatória nova")
    assert response.status_code == 400 and response.json()["field"] == new.pk
    submission.refresh_from_db()
    assert submission.status == "draft" and not submission.answers.exists()
    assert answer(token, {radio.pk: "Sim", new.pk: "Ok"}).status_code == 200


# --- Conferência das respostas ----------------------------------------------------------


def field(kind, **config):
    return FormField(pk=7, type=kind, label="Pergunta", config=config)


TODAY = timezone.localdate()


@pytest.mark.parametrize(
    ("kind", "config", "value", "expected"),
    [
        ("radio", {"options": ["A", "B"]}, "B", "B"),
        ("radio", {"options": ["A"], "allow_other": True}, " Outra ", "Outra"),
        ("select", {"options": ["A"]}, "A", "A"),
        ("checkbox", {"options": ["A", "B"]}, ["B", "A", "B"], ["B", "A"]),
        ("scale", {"min": 0, "max": 3}, 0, 0),
        ("scale", {"min": 0, "max": 3}, "3", 3),
        ("scale", {}, 10, 10),
        ("number", {}, "1,5", 1.5),
        ("number", {}, -2, -2),
        ("date", {}, "2026-11-30", "2026-11-30"),
        ("date", {"allow_future": False}, TODAY.isoformat(), TODAY.isoformat()),
        ("long_text", {"max_length": 5}, " texto longo ", "texto longo"),
    ],
)
def test_good_answers(kind, config, value, expected):
    assert clean_answer(field(kind, **config), value) == expected


@pytest.mark.parametrize(
    ("kind", "config", "value"),
    [
        ("radio", {"options": ["A"]}, "Z"),
        ("radio", {"options": ["A"]}, ["A"]),
        ("radio", {"options": ["A"], "allow_other": True}, "x" * 256),
        ("checkbox", {"options": ["A"]}, "A"),
        ("checkbox", {"options": ["A"]}, ["A", "Z"]),
        ("checkbox", {"options": ["A"]}, [{"a": 1}]),
        ("scale", {"min": 0, "max": 3}, 4),
        ("scale", {"min": 0, "max": 3}, -1),
        ("scale", {}, "abc"),
        ("scale", {}, True),
        ("number", {}, "NaN"),
        ("number", {}, "Infinity"),
        ("number", {"max": 5}, 6),
        ("number", {}, {"a": 1}),
        ("date", {}, "31/12/2026"),
        ("date", {}, 20261231),
        ("date", {"allow_future": False}, (TODAY + timedelta(days=1)).isoformat()),
        ("date", {"allow_past": False}, (TODAY - timedelta(days=1)).isoformat()),
        ("short_text", {}, {"a": 1}),
        ("long_text", {}, "x" * 10_001),
    ],
)
def test_bad_answers_say_which_question(kind, config, value):
    with pytest.raises(FormAnswerError) as caught:
        clean_answer(field(kind, **config), value)
    assert caught.value.field_id == 7


def test_zero_and_false_are_answers():
    assert not is_empty(0) and not is_empty(False)
    assert all(is_empty(value) for value in (None, "", "  ", [], {}))


def test_one_bad_answer_saves_nothing_and_never_echoes_the_text(clinic, form):
    submission, token = send(clinic, form)
    text, radio = by_label(form, "Como você está?"), by_label(form, "Dorme bem?")
    response = answer(token, {text.pk: "Segredo fictício", radio.pk: "Talvez fictício"})
    assert response.status_code == 400 and response.json()["field"] == radio.pk
    assert "fictício" not in response.content.decode()
    submission.refresh_from_db()
    assert submission.status == "draft" and not submission.answers.exists()


def test_second_click_does_not_answer_twice(clinic, form):
    submission, token = send(clinic, form)
    radio = by_label(form, "Dorme bem?")
    assert answer(token, {radio.pk: "Sim"}).status_code == 200
    assert answer(token, {radio.pk: "Não"}).status_code == 400
    assert submission.answers.get().value == "Sim"


def test_hidden_question_takes_no_answer(clinic, form):
    submission, token = send(clinic, form)
    text, radio = by_label(form, "Como você está?"), by_label(form, "Dorme bem?")
    FormField.objects.filter(pk=text.pk).update(is_visible=False, required=True)
    assert answer(token, {text.pk: "x", radio.pk: "Sim"}).status_code == 200
    assert submission.answers.get().field == radio


# --- Lista: quem respondeu ----------------------------------------------------------------


def listed(client, form):
    return next(item for item in client.get("/api/v1/forms/").json()["results"] if item["id"] == form.pk)


def test_list_counts_waiting_and_answered(clinic, desk, form):
    assert (listed(desk, form)["waiting_count"], listed(desk, form)["answered_count"]) == (0, 0)
    _, token = send(clinic, form)
    send(clinic, form)
    # Rascunho interno, sem link, não é "aguardando resposta".
    FormSubmission.objects.create(
        organization=clinic["organization"], form=form, owner=clinic["therapist"], professional=clinic["therapist"], patient=clinic["patient"]
    )
    answer(token, {by_label(form, "Dorme bem?").pk: "Sim"})
    assert (listed(desk, form)["waiting_count"], listed(desk, form)["answered_count"]) == (1, 1)


def test_counts_do_not_reach_who_cannot_see_answers(clinic, desk, form):
    send(clinic, form)
    viewer = make_user("leitura.form@example.test", "Leitura Fictícia")
    add_member(clinic["organization"], viewer, Role.VIEWER, default=True)
    item = listed(client_for(viewer, clinic["organization"]), form)
    assert item["waiting_count"] is None and item["answered_count"] is None


def test_list_does_not_query_per_form(clinic, desk, form, django_assert_max_num_queries):
    for index in range(8):
        copy = desk.post(f"/api/v1/forms/{form.pk}/duplicate/").json()
        send(clinic, TherapeuticForm.objects.get(pk=copy["id"]))
    with django_assert_max_num_queries(16):
        assert len(desk.get("/api/v1/forms/").json()["results"]) >= 9


# --- Modelos prontos ----------------------------------------------------------------------


def test_templates_are_mostly_tap_and_every_one_becomes_a_form(clinic, desk):
    names = ("Primeira consulta (rápida)", "Primeira consulta: criança", "Como foi a sua semana?")
    for name in names:
        template = FormTemplate.objects.get(name=name, is_system_template=True)
        questions = [item for item in template.fields_schema if item["type"] != "heading"]
        tap = [item for item in questions if item["type"] in {"radio", "checkbox", "scale"}]
        assert len(tap) / len(questions) >= 0.6, name
        assert sum(item["required"] for item in questions) <= 2
        created = desk.post(f"/api/v1/forms/from-template/{template.pk}/", {}, format="json")
        assert created.status_code == 201, created.content


def test_only_the_scored_gad7_is_offered(desk):
    names = [item["name"] for item in desk.get("/api/v1/forms/templates/?page_size=100").json()["results"]]
    assert [name for name in names if "GAD-7" in name] == [SCALES["gad7"].name]
