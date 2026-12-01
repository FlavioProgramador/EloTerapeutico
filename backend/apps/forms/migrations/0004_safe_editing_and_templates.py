from django.db import migrations, models

NEVER = ["Nunca", "Às vezes", "Com frequência", "Quase sempre"]


def q(kind, label, *, options=None, help_text="", required=False, placeholder="", **config):
    if options:
        config["options"] = options
    return {
        "type": kind,
        "label": label,
        "help_text": help_text,
        "placeholder": placeholder,
        "required": required,
        "config": config,
    }


def scale(label, low, high, **extra):
    return q("scale", label, min=0, max=10, step=1, min_label=low, max_label=high, **extra)


FIRST = [
    q("heading", "O que te traz aqui", help_text="Não existe resposta certa. Pule o que não quiser responder."),
    q(
        "checkbox",
        "Sobre o que você gostaria de conversar?",
        options=[
            "Ansiedade", "Tristeza ou desânimo", "Estresse", "Relacionamento", "Família", "Trabalho ou estudos",
            "Luto ou perda", "Autoestima", "Sono", "Autoconhecimento", "Outro assunto",
        ],
        help_text="Marque quantas quiser.",
        required=True,
    ),
    q("long_text", "Quer contar um pouco mais?", placeholder="Com as suas palavras, do tamanho que preferir", max_length=2000),
    q("radio", "Há quanto tempo isso acontece?", options=["Menos de 1 mês", "De 1 a 6 meses", "De 6 meses a 1 ano", "Mais de 1 ano", "Não sei dizer"]),
    scale("Quanto isso atrapalha o seu dia a dia?", "Nada", "Muito"),
    q("heading", "Como você está"),
    q("radio", "Como está o seu sono?", options=["Durmo bem", "Demoro a dormir", "Acordo várias vezes", "Durmo demais", "Varia muito"]),
    q("radio", "E a alimentação?", options=["Normal", "Comendo menos", "Comendo mais", "Varia muito"]),
    q("radio", "Você se movimenta ou faz exercício?", options=["Não", "Às vezes", "Toda semana", "Quase todo dia"]),
    scale("Como está a sua energia?", "Sem energia", "Cheio de energia"),
    q("heading", "Saúde"),
    q("radio", "Já fez terapia antes?", options=["Não", "Sim, no passado", "Sim, estou em acompanhamento"]),
    q("radio", "Usa algum medicamento com frequência?", options=["Não", "Sim", "Prefiro conversar na sessão"]),
    q("short_text", "Se usa, qual?", placeholder="Nome e para quê", max_length=255),
    q("short_text", "Algo sobre a sua saúde que seja importante saber?", placeholder="Condições, alergias, cirurgias", max_length=255),
    q("heading", "Para terminar"),
    q("long_text", "O que você espera da terapia?", placeholder="Uma frase já ajuda", max_length=2000),
    q("radio", "Como prefere ser chamado?", options=["Pelo meu nome", "Pelo nome social", "Por um apelido"]),
    q("short_text", "Se quiser, escreva como", max_length=120),
]

WEEK = [
    q("heading", "Como foi a sua semana", help_text="Leva menos de 2 minutos."),
    scale("No geral, como você se sentiu?", "Muito mal", "Muito bem", required=True),
    scale("Como dormiu?", "Muito mal", "Muito bem"),
    q("radio", "Com que frequência se sentiu ansioso?", options=NEVER),
    q("radio", "E desanimado?", options=NEVER),
    q("long_text", "Aconteceu algo que queira levar para a sessão?", placeholder="Pode ser só uma palavra", max_length=2000),
]

CHILD = [
    q("heading", "Quem está respondendo", help_text="Responda pela criança ou adolescente. Pule o que não souber."),
    q("radio", "Você é", options=["Mãe", "Pai", "Avó ou avô", "Outro responsável"], required=True),
    q("radio", "Com quem a criança mora?", options=["Com os pais juntos", "Com a mãe", "Com o pai", "Guarda compartilhada", "Com outro familiar", "Outra situação"]),
    q("heading", "O motivo"),
    q(
        "checkbox",
        "O que preocupa você?",
        options=["Comportamento", "Escola ou aprendizagem", "Medos ou ansiedade", "Tristeza", "Sono", "Alimentação", "Fala ou linguagem", "Convívio com outras crianças", "Mudança na família", "Outro"],
        help_text="Marque quantas quiser.",
        required=True,
    ),
    q("long_text", "Conte um exemplo recente", placeholder="O que aconteceu e como terminou", max_length=2000),
    q("radio", "Quando começou?", options=["Menos de 1 mês", "De 1 a 6 meses", "De 6 meses a 1 ano", "Mais de 1 ano"]),
    q("heading", "O dia a dia"),
    q("radio", "Como está o sono?", options=["Dorme bem", "Demora a dormir", "Acorda à noite", "Pesadelos frequentes"]),
    q("radio", "E a alimentação?", options=["Come bem", "Come pouco", "É seletiva", "Come demais"]),
    q("radio", "Como vai na escola?", options=["Bem", "Com alguma dificuldade", "Com muita dificuldade", "Ainda não frequenta"]),
    q("radio", "Usa medicamento ou faz outro acompanhamento?", options=["Não", "Sim"]),
    q("short_text", "Se sim, qual?", max_length=255),
    q("heading", "Para terminar"),
    q("long_text", "Do que a criança mais gosta?", placeholder="Brincadeiras, personagens, assuntos", max_length=2000),
    q("long_text", "O que você espera do acompanhamento?", max_length=2000),
]

NEW = [
    ("Primeira consulta (rápida)", "Para a gente se conhecer um pouco antes da primeira conversa.", "anamnese", "sparkles", FIRST),
    ("Primeira consulta: criança", "Para conhecer a criança ou o adolescente antes da primeira conversa.", "anamnese", "smile", CHILD),
    ("Como foi a sua semana?", "Um resumo rápido de como você passou, para aproveitar melhor a sessão.", "questionario", "activity", WEEK),
]
# Perguntas se chamam "Item 1" a "Item 7" e não pontua: a versão certa é o GAD-7 padronizado.
OLD_GAD = "Escala de Ansiedade (GAD-7)"


def forward(apps, schema_editor):
    FormTemplate = apps.get_model("forms", "FormTemplate")
    for name, description, category, icon, fields in NEW:
        FormTemplate.objects.update_or_create(
            name=name,
            is_system_template=True,
            organization=None,
            defaults={
                "description": description,
                "category": category,
                "icon": icon,
                "fields_schema": [{**field, "order": index} for index, field in enumerate(fields, start=1)],
                "is_active": True,
            },
        )
    FormTemplate.objects.filter(name=OLD_GAD, is_system_template=True, organization=None).update(is_active=False)


def backward(apps, schema_editor):
    # Modelos novos só são desativados: podem já ter virado formulário da clínica.
    FormTemplate = apps.get_model("forms", "FormTemplate")
    FormTemplate.objects.filter(
        name__in=[item[0] for item in NEW], is_system_template=True, organization=None
    ).update(is_active=False)
    FormTemplate.objects.filter(name=OLD_GAD, is_system_template=True, organization=None).update(is_active=True)


class Migration(migrations.Migration):
    dependencies = [("forms", "0003_standardized_scales")]

    operations = [
        migrations.AddField(
            model_name="formfield",
            name="removed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(forward, backward),
    ]
