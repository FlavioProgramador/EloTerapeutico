"""Escalas padronizadas: modelos, pontuação, alerta e histórico (dados fictícios)."""

from __future__ import annotations

import pytest

from apps.communications.models import InAppNotification
from apps.communications.services.public_actions import issue_form_access_link, submit_public_form
from apps.communications.tests.test_system_notifications import (
    add_member,
    client_for,
    make_organization,
    make_patient,
    make_user,
)
from apps.forms.models import FormAnswer, FormSubmission, FormTemplate, TherapeuticForm
from apps.forms.services.scales import SCALES, score_answers
from apps.forms.services.submissions import submit_form_submission
from apps.organizations.models import OrganizationMembership

pytestmark = pytest.mark.django_db

HISTORY = "/api/v1/forms/scales/history/"
APPLY = "/api/v1/forms/scales/apply/"


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.escalas@example.test", "Ana Terapeuta")
    organization = make_organization(therapist, "clinica-escalas")
    receptionist = make_user("recepcao.escalas@example.test", "Bruno Recepção")
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST, default=True)
    patient = make_patient(organization, therapist)
    return {"therapist": therapist, "organization": organization, "receptionist": receptionist, "patient": patient}


def _form_from_template(clinic, key: str) -> TherapeuticForm:
    template = FormTemplate.objects.get(scale_key=key, is_system_template=True)
    response = client_for(clinic["therapist"], clinic["organization"]).post(
        f"/api/v1/forms/from-template/{template.pk}/", {}, format="json"
    )
    assert response.status_code == 201, response.content
    return TherapeuticForm.objects.get(pk=response.json()["id"])


def _submission(clinic, form: TherapeuticForm, choices: list[int]) -> FormSubmission:
    """Rascunho com as respostas (índice da opção para cada pergunta, na ordem)."""

    submission = FormSubmission.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        professional=clinic["therapist"],
        form=form,
        patient=clinic["patient"],
        status=FormSubmission.Status.DRAFT,
    )
    questions = [field for field in form.fields.order_by("order") if field.internal_id]
    options = SCALES[form.source_template.scale_key].options
    for field, choice in zip(questions, choices, strict=False):
        FormAnswer.objects.create(submission=submission, field=field, value=options[choice])
    return submission


def test_system_templates_exist_with_official_items():
    phq9 = FormTemplate.objects.get(scale_key="phq9", is_system_template=True)
    gad7 = FormTemplate.objects.get(scale_key="gad7", is_system_template=True)
    assert phq9.category == "escalas" and gad7.category == "escalas"
    assert sum(1 for field in phq9.fields_schema if field.get("internal_id")) == 9
    assert sum(1 for field in gad7.fields_schema if field.get("internal_id")) == 7


def test_score_and_band_are_saved_on_submit(clinic, django_capture_on_commit_callbacks):
    form = _form_from_template(clinic, "gad7")
    assert [field.internal_id for field in form.fields.order_by("order") if field.internal_id] == [
        f"gad7_{index}" for index in range(1, 8)
    ]
    submission = _submission(clinic, form, [1, 2, 1, 2, 1, 2, 2])  # 11 pontos
    with django_capture_on_commit_callbacks(execute=True):
        submit_form_submission(actor=clinic["therapist"], submission=submission)
    submission.refresh_from_db()
    assert submission.score == 11
    assert submission.score_band == "Moderada"
    assert submission.score_flags == []
    assert not InAppNotification.objects.filter(notification_type="forms.scale_attention").exists()


def test_phq9_item_9_warns_the_therapist_without_patient_name(clinic, django_capture_on_commit_callbacks):
    form = _form_from_template(clinic, "phq9")
    submission = _submission(clinic, form, [0, 0, 0, 0, 0, 0, 0, 0, 1])
    with django_capture_on_commit_callbacks(execute=True):
        submit_form_submission(actor=clinic["therapist"], submission=submission)
    submission.refresh_from_db()
    assert submission.score == 1 and submission.score_band == "Mínima"
    assert submission.score_flags
    notice = InAppNotification.objects.get(notification_type="forms.scale_attention")
    assert notice.recipient_id == clinic["therapist"].pk
    assert notice.priority == InAppNotification.Priority.HIGH
    assert clinic["patient"].full_name not in notice.message


def test_public_link_answers_are_scored(clinic):
    form = _form_from_template(clinic, "phq9")
    submission = FormSubmission.objects.create(
        organization=clinic["organization"],
        owner=clinic["therapist"],
        form=form,
        patient=clinic["patient"],
        status=FormSubmission.Status.DRAFT,
    )
    raw = issue_form_access_link(clinic["therapist"], clinic["patient"], submission).rsplit("/", 1)[-1]
    options = SCALES["phq9"].options
    answers = {str(field.pk): options[3] for field in form.fields.all() if field.internal_id}
    submit_public_form(raw, answers)
    submission.refresh_from_db()
    assert submission.score == 27 and submission.score_band == "Grave"


def test_edited_form_is_left_unscored():
    scale = SCALES["phq9"]
    answers = {scale.internal_id(index): scale.options[1] for index in range(1, 9)}  # falta a 9
    assert score_answers(scale, answers) is None
    answers[scale.internal_id(9)] = "Resposta reescrita"
    assert score_answers(scale, answers) is None


def test_history_follows_clinical_record_access(clinic, django_capture_on_commit_callbacks):
    form = _form_from_template(clinic, "gad7")
    for choices in ([3] * 7, [1] * 7):
        submission = _submission(clinic, form, choices)
        with django_capture_on_commit_callbacks(execute=True):
            submit_form_submission(actor=clinic["therapist"], submission=submission)

    data = client_for(clinic["therapist"], clinic["organization"]).get(
        HISTORY, {"patient": clinic["patient"].pk}
    ).json()
    [series] = data["scales"]
    assert series["key"] == "gad7" and series["max_score"] == 21
    assert [point["score"] for point in series["points"]] == [21, 7]

    # Recepção vê o cadastro, mas não dados clínicos.
    response = client_for(clinic["receptionist"], clinic["organization"]).get(
        HISTORY, {"patient": clinic["patient"].pk}
    )
    assert response.status_code == 403

    colleague = make_user("colega.escalas@example.test", "Colega Fictícia")
    add_member(clinic["organization"], colleague, OrganizationMembership.Role.THERAPIST)
    assert (
        client_for(colleague, clinic["organization"]).get(HISTORY, {"patient": clinic["patient"].pk}).status_code
        == 403
    )

    stranger = make_user("fora.escalas@example.test", "Pessoa de Fora")
    other = make_organization(stranger, "outra-clinica-escalas")
    assert client_for(stranger, other).get(HISTORY, {"patient": clinic["patient"].pk}).status_code == 404


def test_assisted_application_scores_and_reuses_the_clinic_form(clinic):
    therapist = client_for(clinic["therapist"], clinic["organization"])
    scales = {item["key"]: item for item in therapist.get("/api/v1/forms/scales/").json()["scales"]}
    phq9 = scales["phq9"]
    assert len(phq9["items"]) == 9 and phq9["options"][0] == "Nenhuma vez"

    answers = {item["id"]: phq9["options"][2] for item in phq9["items"]}  # 18 pontos
    first = therapist.post(APPLY, {"patient": clinic["patient"].pk, "scale": "phq9", "answers": answers}, format="json")
    assert first.status_code == 201, first.content
    assert first.json()["score"] == 18 and first.json()["band"] == "Moderadamente grave"
    assert first.json()["needs_attention"] is True  # item 9 > 0

    second = therapist.post(APPLY, {"patient": clinic["patient"].pk, "scale": "phq9", "answers": answers}, format="json")
    assert second.status_code == 201
    assert TherapeuticForm.objects.filter(organization=clinic["organization"], source_template__scale_key="phq9").count() == 1

    incomplete = dict(list(answers.items())[:5])
    assert therapist.post(
        APPLY, {"patient": clinic["patient"].pk, "scale": "phq9", "answers": incomplete}, format="json"
    ).status_code == 400

    receptionist = client_for(clinic["receptionist"], clinic["organization"])
    assert receptionist.post(
        APPLY, {"patient": clinic["patient"].pk, "scale": "phq9", "answers": answers}, format="json"
    ).status_code == 403
