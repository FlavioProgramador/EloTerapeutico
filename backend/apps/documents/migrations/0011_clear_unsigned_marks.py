"""``signed_at`` era preenchido ao gerar o PDF, sem ninguém assinar. Tira essa marca dos documentos antigos."""

from django.db import migrations
from django.db.models import F


def clear(apps, schema_editor):
    document = apps.get_model("documents", "GeneratedDocument")
    document.objects.filter(signed_at__isnull=False, signed_at=F("generated_at")).update(signed_at=None)


def restore(apps, schema_editor):
    document = apps.get_model("documents", "GeneratedDocument")
    document.objects.filter(
        signed_at__isnull=True, generated_at__isnull=False, requires_signature_snapshot=True
    ).update(signed_at=F("generated_at"))


class Migration(migrations.Migration):
    dependencies = [("documents", "0010_signature_requests")]

    operations = [migrations.RunPython(clear, restore)]
