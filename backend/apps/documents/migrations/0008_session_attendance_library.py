"""A declaração de comparecimento da biblioteca passa a citar a sessão.

Antes ela dizia "nesta data" e usava a data da emissão: emitida dias depois,
saía com a data errada. Só muda o modelo da biblioteca que ainda está como
foi semeado; cópias das clínicas não são tocadas.
"""

from django.db import migrations

NAME = "Declaração de Comparecimento"
OLD = (
    "# Declaração de comparecimento\n\nDeclaro que **{{paciente.nome}}** compareceu a atendimento "
    "profissional nesta data.\n\nEmitido em {{documento.data_emissao}}."
)
NEW = (
    "# Declaração de comparecimento\n\nDeclaro, para os devidos fins, que **{{paciente.nome}}** "
    "compareceu a atendimento profissional ({{sessao.modalidade}}) em {{sessao.data}}, "
    "das {{sessao.horario}}.\n\nEmitido em {{documento.data_emissao}}."
)
DESCRIPTION_OLD = "Registra o comparecimento do paciente ao atendimento."
DESCRIPTION_NEW = "Registra o comparecimento a uma sessão. Emita pela sessão realizada na agenda."


def _swap(apps, content_from, content_to, description_to):
    # O conteúdo é cifrado no banco: compara já decifrado, um a um.
    DocumentTemplate = apps.get_model("documents", "DocumentTemplate")
    for template in DocumentTemplate.objects.filter(owner=None, is_library_template=True, name=NAME):
        if template.content == content_from:
            template.content = content_to
            template.description = description_to
            template.save(update_fields=["content", "description"])


def forwards(apps, schema_editor):
    _swap(apps, OLD, NEW, DESCRIPTION_NEW)


def backwards(apps, schema_editor):
    _swap(apps, NEW, OLD, DESCRIPTION_OLD)


class Migration(migrations.Migration):
    dependencies = [("documents", "0007_generated_document_appointment")]

    operations = [migrations.RunPython(forwards, backwards)]
