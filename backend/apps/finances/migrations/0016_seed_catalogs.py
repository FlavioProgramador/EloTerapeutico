"""Categorias de despesa iniciais das organizações existentes.

As despesas antigas não são reclassificadas: o código delas é mais amplo que as
categorias (ex.: "contas de consumo" pode ser água ou luz).
"""

from django.db import migrations

CATEGORIES = (
    ("Água", "Conta de água e esgoto", "#3B82F6", "utilities"),
    ("Aluguel", "Aluguel do espaço", "#EF4444", "rent"),
    ("Condomínio", "Taxa de condomínio", "#EC4899", "rent"),
    ("Energia elétrica", "Conta de luz", "#F59E0B", "utilities"),
    ("Impostos", "Tributos e taxas", "#DC2626", "taxes"),
    ("Internet e telefone", "Serviços de comunicação", "#8B5CF6", "utilities"),
    ("Manutenção", "Reparos e consertos", "#F97316", "services"),
    ("Marketing", "Divulgação e anúncios", "#14B8A6", "marketing"),
    ("Material de escritório", "Papelaria e suprimentos", "#0D9488", "material"),
    ("Material de limpeza", "Produtos de limpeza", "#06B6D4", "material"),
    ("Outros", "Despesas diversas", "#64748B", "other"),
    ("Repasses", "Repasse aos profissionais", "#0EA5E9", "services"),
    ("Software e assinaturas", "Sistemas e serviços digitais", "#6366F1", "software"),
)


def seed(apps, schema_editor):
    Organization = apps.get_model("organizations", "Organization")
    ExpenseCategory = apps.get_model("financeiro", "ExpenseCategory")
    for organization in Organization.objects.iterator():
        if ExpenseCategory.objects.filter(organization=organization).exists():
            continue
        ExpenseCategory.objects.bulk_create(
            ExpenseCategory(
                organization=organization, name=name, description=description, color=color, kind=kind, is_system=True
            )
            for name, description, color, kind in CATEGORIES
        )


class Migration(migrations.Migration):
    dependencies = [("financeiro", "0015_catalogs"), ("organizations", "0002_clinic_profile")]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
