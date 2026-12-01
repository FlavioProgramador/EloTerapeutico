"""Escalas padronizadas: perguntas, pontuação e faixas de referência.

O sistema só soma os pontos e mostra a faixa de referência publicada do
instrumento. A interpretação clínica é do terapeuta: nada aqui é diagnóstico.

As perguntas são reconhecidas pelo ``internal_id`` (``phq9_1``...) e as
respostas pelo texto oficial da opção. Se o formulário foi editado e a conta
não fecha, a resposta fica sem pontuação, em vez de mostrar um número errado.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field

FREQUENCY_OPTIONS = ["Nenhuma vez", "Vários dias", "Mais da metade dos dias", "Quase todos os dias"]
FREQUENCY_INTRO = (
    "Durante as últimas 2 semanas, com que frequência você foi incomodado(a) por cada um dos problemas abaixo?"
)


@dataclass(frozen=True)
class Band:
    minimum: int
    maximum: int
    label: str


@dataclass(frozen=True)
class Scale:
    key: str
    name: str
    short_name: str
    description: str
    items: list[str]
    bands: list[Band]
    options: list[str] = field(default_factory=lambda: list(FREQUENCY_OPTIONS))
    # Perguntas que, com qualquer pontuação acima de zero, pedem atenção do terapeuta.
    attention_items: dict[int, str] = field(default_factory=dict)

    @property
    def max_score(self) -> int:
        return (len(self.options) - 1) * len(self.items)

    def internal_id(self, index: int) -> str:
        return f"{self.key}_{index}"

    def band_for(self, score: int) -> str:
        for band in self.bands:
            if band.minimum <= score <= band.maximum:
                return band.label
        return ""


SCALES: dict[str, Scale] = {
    "phq9": Scale(
        key="phq9",
        name="PHQ-9 · Questionário sobre a saúde do paciente",
        short_name="PHQ-9",
        description=(
            "Rastreio e acompanhamento de sintomas depressivos nas últimas 2 semanas (9 perguntas, 0 a 27 pontos). "
            "Uso livre, sem necessidade de autorização. A pontuação apoia a avaliação do terapeuta e não é diagnóstico."
        ),
        items=[
            "Pouco interesse ou pouco prazer em fazer as coisas",
            "Se sentir para baixo, deprimido(a) ou sem perspectiva",
            "Dificuldade para pegar no sono ou permanecer dormindo, ou dormir mais do que de costume",
            "Se sentir cansado(a) ou com pouca energia",
            "Falta de apetite ou comendo demais",
            "Se sentir mal consigo mesmo(a), ou achar que é um fracasso ou que decepcionou sua família ou você mesmo(a)",
            "Dificuldade para se concentrar nas coisas, como ler o jornal ou ver televisão",
            "Lentidão para se mover ou falar, a ponto de outros perceberem; ou o oposto, estar tão agitado(a) "
            "ou inquieto(a) que anda de um lado para o outro mais que o costume",
            "Pensar em se ferir de alguma maneira ou que seria melhor estar morto(a)",
        ],
        bands=[
            Band(0, 4, "Mínima"),
            Band(5, 9, "Leve"),
            Band(10, 14, "Moderada"),
            Band(15, 19, "Moderadamente grave"),
            Band(20, 27, "Grave"),
        ],
        attention_items={9: "Pergunta 9 (pensamentos de morte ou de se ferir) acima de zero"},
    ),
    "gad7": Scale(
        key="gad7",
        name="GAD-7 · Escala de ansiedade generalizada",
        short_name="GAD-7",
        description=(
            "Rastreio e acompanhamento de sintomas de ansiedade nas últimas 2 semanas (7 perguntas, 0 a 21 pontos). "
            "Uso livre, sem necessidade de autorização. A pontuação apoia a avaliação do terapeuta e não é diagnóstico."
        ),
        items=[
            "Sentir-se nervoso(a), ansioso(a) ou muito tenso(a)",
            "Não ser capaz de impedir ou de controlar as preocupações",
            "Preocupar-se muito com diversas coisas",
            "Dificuldade para relaxar",
            "Ficar tão agitado(a) que se torna difícil permanecer sentado(a)",
            "Ficar facilmente aborrecido(a) ou irritado(a)",
            "Sentir medo como se algo horrível fosse acontecer",
        ],
        bands=[
            Band(0, 4, "Mínima"),
            Band(5, 9, "Leve"),
            Band(10, 14, "Moderada"),
            Band(15, 21, "Grave"),
        ],
    ),
}


def template_fields(scale: Scale) -> list[dict]:
    """Campos do formulário-modelo da escala (formato de ``FormTemplate.fields_schema``)."""

    fields: list[dict] = [
        {"type": "heading", "label": FREQUENCY_INTRO, "required": False, "order": 1, "config": {}},
    ]
    for index, item in enumerate(scale.items, start=1):
        fields.append(
            {
                "type": "radio",
                "label": f"{index}. {item}",
                "required": True,
                "order": index + 1,
                "internal_id": scale.internal_id(index),
                "config": {"options": list(scale.options)},
            }
        )
    return fields


@dataclass(frozen=True)
class ScoreResult:
    score: int
    band: str
    flags: list[str]


def score_answers(scale: Scale, answers: Mapping[str, object]) -> ScoreResult | None:
    """Soma as respostas (``internal_id`` -> texto da opção). ``None`` se faltar ou não bater algo."""

    total = 0
    flags: list[str] = []
    for index in range(1, len(scale.items) + 1):
        value = answers.get(scale.internal_id(index))
        if not isinstance(value, str) or value not in scale.options:
            return None
        points = scale.options.index(value)
        total += points
        if points > 0 and index in scale.attention_items:
            flags.append(scale.attention_items[index])
    return ScoreResult(score=total, band=scale.band_for(total), flags=flags)


def describe(scale: Scale) -> dict[str, object]:
    return {
        "key": scale.key,
        "name": scale.name,
        "short_name": scale.short_name,
        "max_score": scale.max_score,
        "bands": [{"min": band.minimum, "max": band.maximum, "label": band.label} for band in scale.bands],
    }


def scale_for_submission(submission) -> Scale | None:
    template = getattr(submission.form, "source_template", None)
    key = getattr(template, "scale_key", "") if template is not None else ""
    return SCALES.get(key) if key else None


def apply_score(submission) -> ScoreResult | None:
    """Pontua uma resposta enviada de escala padronizada e avisa o terapeuta se algo pede atenção."""

    from django.db import transaction

    from apps.forms.models import FormSubmission

    scale = scale_for_submission(submission)
    if scale is None:
        return None
    answers = {
        answer.field.internal_id: answer.value
        for answer in submission.answers.select_related("field")
        if answer.field.internal_id
    }
    result = score_answers(scale, answers)
    if result is None:
        FormSubmission.objects.filter(pk=submission.pk).update(score=None, score_band="", score_flags=[])
        return None
    FormSubmission.objects.filter(pk=submission.pk).update(
        score=result.score, score_band=result.band, score_flags=result.flags
    )
    if result.flags:
        transaction.on_commit(lambda: _notify_attention(submission, scale))
    return result


def _notify_attention(submission, scale: Scale) -> None:
    from apps.communications.models import InAppNotification
    from apps.communications.services.system_notifications import _notify

    recipient = submission.professional or submission.owner
    if recipient is None:
        return
    _notify(
        organization=submission.organization,
        owner=submission.owner,
        recipient=recipient,
        title=f"{scale.short_name}: resposta que pede atenção",
        message=(
            f"Uma resposta ao {scale.short_name} marcou um item que pede atenção. "
            "Veja as respostas no prontuário do paciente."
        ),
        event_type="forms.scale_attention",
        category=InAppNotification.Category.FORMS,
        priority=InAppNotification.Priority.HIGH,
        internal_url=f"/dashboard/records/{submission.patient_id}?tab=forms" if submission.patient_id else "",
        action_label="Ver respostas",
        deduplication_key=f"forms.scale_attention:{submission.pk}",
    )


def scale_history(patient) -> list[dict[str, object]]:
    """Pontuações enviadas do paciente, agrupadas por escala, em ordem de data."""

    from apps.forms.models import FormSubmission

    submissions = (
        FormSubmission.objects.filter(
            organization=patient.organization,
            patient=patient,
            status__in=[FormSubmission.Status.SUBMITTED, FormSubmission.Status.REVIEWED],
            score__isnull=False,
        )
        .exclude(form__source_template__scale_key="")
        .select_related("form__source_template")
        .order_by("submitted_at", "pk")
    )
    series: dict[str, dict[str, object]] = {}
    points: dict[str, list[dict[str, object]]] = {}
    for submission in submissions:
        scale = scale_for_submission(submission)
        if scale is None:
            continue
        if scale.key not in series:
            points[scale.key] = []
            series[scale.key] = {**describe(scale), "points": points[scale.key]}
        points[scale.key].append(
            {
                "submission_id": submission.pk,
                "date": submission.submitted_at,
                "score": submission.score,
                "band": submission.score_band,
                "needs_attention": bool(submission.score_flags),
            }
        )
    return list(series.values())


def definitions() -> list[dict[str, object]]:
    """Escalas disponíveis com perguntas e opções (para a tela de aplicação assistida)."""

    return [
        {
            **describe(scale),
            "description": scale.description,
            "intro": FREQUENCY_INTRO,
            "options": list(scale.options),
            "items": [{"id": scale.internal_id(index), "label": item} for index, item in enumerate(scale.items, 1)],
        }
        for scale in SCALES.values()
    ]


def _scale_form(*, organization, actor, scale: Scale):
    """Formulário da clínica para a escala; criado do modelo do sistema na primeira aplicação."""

    from apps.forms.models import FormTemplate, TherapeuticForm
    from apps.forms.services.therapeutic_forms import replace_form_fields

    template = FormTemplate.objects.get(scale_key=scale.key, is_system_template=True, is_active=True)
    form = (
        TherapeuticForm.objects.filter(
            organization=organization, source_template=template, status=TherapeuticForm.Status.ACTIVE
        )
        .order_by("pk")
        .first()
    )
    if form is not None and score_answers(
        scale, {field.internal_id: scale.options[0] for field in form.current_fields if field.internal_id}
    ):
        return form
    form = TherapeuticForm.objects.create(
        organization=organization,
        owner=actor,
        created_by=actor,
        updated_by=actor,
        name=scale.name,
        description=scale.description,
        category=template.category,
        source_template=template,
    )
    replace_form_fields(form=form, fields=template.fields_schema)
    return form


def apply_scale(*, actor, organization, patient, scale_key: str, answers: dict[str, str]):
    """Aplicação assistida: grava as respostas como um formulário enviado e pontua."""

    from django.core.exceptions import ValidationError
    from django.db import transaction

    from apps.forms.models import FormAnswer, FormSubmission

    scale = SCALES.get(scale_key)
    if scale is None:
        raise ValidationError({"scale": "Escala desconhecida."})
    if score_answers(scale, answers) is None:
        raise ValidationError({"answers": "Responda todas as perguntas com uma das opções."})
    with transaction.atomic():
        form = _scale_form(organization=organization, actor=actor, scale=scale)
        submission = FormSubmission.objects.create(
            organization=organization,
            owner=patient.therapist or actor,
            professional=actor,
            form=form,
            patient=patient,
            status=FormSubmission.Status.DRAFT,
        )
        for field in form.current_fields:
            if field.internal_id in answers:
                FormAnswer.objects.create(submission=submission, field=field, value=answers[field.internal_id])
        submission.submit(actor)
        apply_score(submission)
    submission.refresh_from_db()
    return submission
