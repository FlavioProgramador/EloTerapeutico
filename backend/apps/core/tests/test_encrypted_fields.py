"""Um texto que não pôde ser lido nunca pode ser gravado por cima do original."""

import copy
import logging
import os
import pickle
import subprocess
import sys
from pathlib import Path

import pytest
from django.db import transaction
from django.db.models import TextField
from django.db.models.functions import Cast
from rest_framework.test import APIClient

from apps.core.fields import (
    UNREADABLE_PLACEHOLDER,
    UnreadableDataError,
    decrypt_value,
    encrypt_value,
    encrypted,
)
from apps.patients.models import Patient
from apps.records.models import Anamnesis
from apps.users.models import User

KEY_A = "chave-ficticia-a"
KEY_B = "chave-ficticia-b"


@pytest.fixture(autouse=True)
def _keys(settings, monkeypatch):
    settings.FIELD_ENCRYPTION_KEY = KEY_A
    settings.FIELD_ENCRYPTION_KEY_V2 = ""
    monkeypatch.setattr(encrypted, "_last_alert_at", None)


@pytest.fixture
def therapist(db):
    return User.objects.create_user(
        email="cripto@example.com",
        password="password",
        full_name="Terapeuta Fictícia",
        role=User.Role.THERAPIST,
    )


@pytest.fixture
def anamnesis(therapist):
    patient = Patient.objects.create(full_name="Paciente Fictícia", therapist=therapist, status=Patient.Status.ACTIVE)
    return Anamnesis.objects.create(
        patient=patient, chief_complaint="Queixa fictícia", history="Histórico fictício", created_by=therapist
    )


def _stored(instance, field):
    return (
        type(instance).objects.annotate(raw=Cast(field, TextField())).values_list("raw", flat=True).get(pk=instance.pk)
    )


# ── Leitura e escrita ────────────────────────────────────────────────────────


def test_saving_a_record_read_with_the_wrong_key_keeps_the_original(settings, anamnesis):
    before = _stored(anamnesis, "chief_complaint")
    settings.FIELD_ENCRYPTION_KEY = KEY_B

    loaded = Anamnesis.objects.get(pk=anamnesis.pk)
    assert loaded.chief_complaint == UNREADABLE_PLACEHOLDER
    loaded.save()

    assert _stored(anamnesis, "chief_complaint") == before
    settings.FIELD_ENCRYPTION_KEY = KEY_A
    assert Anamnesis.objects.get(pk=anamnesis.pk).chief_complaint == "Queixa fictícia"


@pytest.mark.parametrize("text", [UNREADABLE_PLACEHOLDER, f"antes {UNREADABLE_PLACEHOLDER} depois"])
def test_placeholder_as_plain_text_is_refused(text):
    with pytest.raises(UnreadableDataError):
        encrypt_value(text)


def test_json_snapshot_with_the_placeholder_is_refused():
    with pytest.raises(UnreadableDataError):
        encrypt_value('{"content": "[DADO INACESS\\u00cdVEL]"}')


@pytest.mark.parametrize("clone", [copy.copy, copy.deepcopy, lambda value: pickle.loads(pickle.dumps(value))])
def test_copies_of_an_unreadable_value_keep_the_original(settings, clone):
    token = encrypt_value("texto fictício")
    settings.FIELD_ENCRYPTION_KEY = KEY_B

    assert encrypt_value(clone(decrypt_value(token))) == token


def test_value_already_damaged_does_not_block_the_rest_of_the_record():
    # A versão antiga gravou o aviso no lugar do texto; o registro segue editável.
    fernet = encrypted.Fernet(encrypted._derive_key(KEY_A))
    text = f"trecho {UNREADABLE_PLACEHOLDER}"
    token = "v1:" + fernet.encrypt(text.encode()).decode()

    value = copy.deepcopy(decrypt_value(token))

    assert value == text
    assert encrypt_value(value) == token


def test_api_refuses_a_form_sent_back_with_the_placeholder(settings, anamnesis, therapist):
    before = _stored(anamnesis, "history")
    settings.FIELD_ENCRYPTION_KEY = KEY_B
    client = APIClient()
    client.force_authenticate(therapist)
    url = f"/api/v1/records/patients/{anamnesis.patient_id}/anamnesis/"

    response = client.patch(url, {"history": UNREADABLE_PLACEHOLDER}, format="json")

    assert response.status_code == 409, response.data
    assert response.data["error"]["code"] == "UNREADABLE_DATA"
    # O save() recusado marca a transação do teste para rollback; aqui só falta conferir o banco.
    transaction.set_rollback(False)
    assert _stored(anamnesis, "history") == before


# ── Troca de chave ───────────────────────────────────────────────────────────


def test_new_key_writes_and_old_key_still_reads(settings):
    old = encrypt_value("antigo")
    settings.FIELD_ENCRYPTION_KEY_V2 = KEY_B
    new = encrypt_value("novo")

    assert decrypt_value(old) == "antigo"
    assert decrypt_value(new) == "novo"
    settings.FIELD_ENCRYPTION_KEY = "outra-chave"
    assert decrypt_value(new) == "novo"


def test_rotation_can_be_repeated_after_the_new_key_becomes_the_main_one(settings):
    settings.FIELD_ENCRYPTION_KEY_V2 = KEY_B
    token = encrypt_value("texto")

    settings.FIELD_ENCRYPTION_KEY, settings.FIELD_ENCRYPTION_KEY_V2 = KEY_B, ""
    assert decrypt_value(token) == "texto"
    settings.FIELD_ENCRYPTION_KEY_V2 = "chave-ficticia-c"
    assert decrypt_value(token) == "texto"


def test_settings_read_the_new_key_from_the_environment():
    result = subprocess.run(  # noqa: S603
        [sys.executable, "-c", "from django.conf import settings; print(settings.FIELD_ENCRYPTION_KEY_V2)"],
        env={**os.environ, "DJANGO_SETTINGS_MODULE": "config.settings.test", "FIELD_ENCRYPTION_KEY_V2": KEY_B},
        cwd=Path(__file__).resolve().parents[3],
        capture_output=True,
        text=True,
        timeout=60,
    )

    assert result.stdout.strip().splitlines()[-1:] == [KEY_B], result.stderr


# ── Alerta ───────────────────────────────────────────────────────────────────


def test_unreadable_data_raises_one_critical_alert_without_content(settings, caplog):
    token = encrypt_value("texto fictício")
    settings.FIELD_ENCRYPTION_KEY = KEY_B

    with caplog.at_level(logging.CRITICAL, logger="apps.core.fields.encrypted"):
        decrypt_value(token)
        decrypt_value(token)

    assert [record.getMessage() for record in caplog.records] == ["encrypted_field_unreadable"]
    assert token not in str(caplog.records[0].__dict__)
