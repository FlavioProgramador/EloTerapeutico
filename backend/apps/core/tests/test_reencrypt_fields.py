"""Comando que regrava os campos criptografados com a chave nova."""

from io import StringIO

import pytest
from django.core.management import CommandError, call_command
from django.db.models import TextField, Value
from django.db.models.functions import Cast

from apps.core.fields import UNREADABLE_PLACEHOLDER, encrypted
from apps.patients.models import Patient
from apps.records.models import Anamnesis
from apps.users.models import User

NEW = "chave-ficticia-nova"


@pytest.fixture(autouse=True)
def _keys(settings, monkeypatch):
    # A chave principal fica a do ambiente: as migrations já gravaram modelos com ela.
    settings.FIELD_ENCRYPTION_KEY_V2 = ""
    monkeypatch.setattr(encrypted, "_last_alert_at", None)


@pytest.fixture
def anamnesis(db):
    therapist = User.objects.create_user(
        email="rotacao@example.com", password="password", full_name="Terapeuta Fictícia", role=User.Role.THERAPIST
    )
    patient = Patient.objects.create(full_name="Paciente Fictícia", therapist=therapist, status=Patient.Status.ACTIVE)
    return Anamnesis.objects.create(
        patient=patient, chief_complaint="Queixa fictícia", history="Histórico fictício", created_by=therapist
    )


def _stored(instance, field="chief_complaint"):
    return (
        type(instance).objects.annotate(raw=Cast(field, TextField())).values_list("raw", flat=True).get(pk=instance.pk)
    )


def _store_raw(instance, field, raw):
    type(instance).objects.filter(pk=instance.pk).update(**{field: Value(raw, output_field=TextField())})


def _run(*args):
    out = StringIO()
    call_command("reencrypt_fields", *args, stdout=out)
    return out.getvalue()


def test_moves_data_to_the_new_key(settings, anamnesis):
    updated_at = Anamnesis.objects.get(pk=anamnesis.pk).updated_at
    settings.FIELD_ENCRYPTION_KEY_V2 = NEW

    _run("--batch-size", "1")

    settings.FIELD_ENCRYPTION_KEY, settings.FIELD_ENCRYPTION_KEY_V2 = NEW, ""
    loaded = Anamnesis.objects.get(pk=anamnesis.pk)
    assert (loaded.chief_complaint, loaded.history) == ("Queixa fictícia", "Histórico fictício")
    assert loaded.updated_at == updated_at


def test_dry_run_writes_nothing(settings, anamnesis):
    before = _stored(anamnesis)
    settings.FIELD_ENCRYPTION_KEY_V2 = NEW

    output = _run("--dry-run")

    assert "valores a regravar; 0 já na chave atual" in output
    assert _stored(anamnesis) == before


def test_second_run_has_nothing_to_do(settings, anamnesis):
    settings.FIELD_ENCRYPTION_KEY_V2 = NEW
    _run()
    after_first = _stored(anamnesis)

    assert "0 valores regravados" in _run()
    assert _stored(anamnesis) == after_first


def test_unreadable_values_are_kept_and_fail_the_command(settings, anamnesis):
    before = _stored(anamnesis)
    settings.FIELD_ENCRYPTION_KEY = "chave-errada"
    settings.FIELD_ENCRYPTION_KEY_V2 = NEW

    out = StringIO()
    with pytest.raises(CommandError, match="valores ilegíveis"):
        call_command("reencrypt_fields", stdout=out)
    assert f"records.Anamnesis.chief_complaint: pk={anamnesis.pk}" in out.getvalue()
    assert _stored(anamnesis) == before


def test_reports_records_already_overwritten_by_the_placeholder(settings, anamnesis):
    # Dano deixado pela versão antiga, que gravava o aviso como se fosse o texto.
    fernet = encrypted.Fernet(encrypted._derive_key(settings.FIELD_ENCRYPTION_KEY))
    _store_raw(anamnesis, "history", "v1:" + fernet.encrypt(UNREADABLE_PLACEHOLDER.encode()).decode())

    output = _run("--dry-run")

    assert "1 valor já perdido" in output
    assert f"records.Anamnesis.history: pk={anamnesis.pk}" in output
