"""Ciclo do anexo na fila: quarentena, análise, liberação, rejeição e limpeza."""

from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.urls import reverse
from django.utils import timezone

from apps.core.tests.celery_tasks import run_task
from apps.records.services import clinical_document_scanning
from apps.records.services.clinical_document_scanning import (
    ClinicalDocumentQuarantineMissing,
    ClinicalDocumentScanStateError,
    process_clinical_document_scan,
)
from apps.records.services.malware_scanning import (
    MalwareScannerProtocolError,
    MalwareScannerUnavailable,
    MalwareScanResult,
)
from apps.records.tasks import (
    cleanup_rejected_clinical_documents,
    dispatch_pending_document_scans,
    recover_stuck_document_scans,
    scan_clinical_document,
)
from apps.records.tests.conftest import set_creation_order, stored_files
from apps.records.tests.fake_clamd import FakeClamd, unreachable_clamd
from apps.records.treatment_models import ClinicalDocument

pytestmark = pytest.mark.django_db

CONTENT = b"%PDF-1.4\nanexo ficticio\n%%EOF"
Status = ClinicalDocument.ScanStatus


@pytest.fixture
def clinic(make_clinic, media_dir):
    return make_clinic("anexos")


def make_document(clinic, *, content: bytes | None = CONTENT, **fields) -> ClinicalDocument:
    document = ClinicalDocument(
        organization=clinic.organization,
        patient=clinic.patient,
        uploaded_by=clinic.therapist,
        original_name="laudo-ficticio.pdf",
        content_type="application/pdf",
        size_bytes=len(content or b""),
        checksum="a" * 64,
        **fields,
    )
    if content is not None:
        document.quarantine_file.save("laudo-ficticio.pdf", ContentFile(content), save=False)
    document.save()
    return document


def download(api_client, clinic, document):
    api_client.force_authenticate(clinic.therapist)
    return api_client.get(reverse("clinical-document-download", kwargs={"pk": document.pk}))


# Análise ------------------------------------------------------------------


def test_unreachable_antivirus_never_releases_the_file(settings, api_client, clinic, media_dir):
    document = make_document(clinic)
    unreachable_clamd(settings)

    with pytest.raises(MalwareScannerUnavailable):
        run_task(scan_clinical_document, document.pk)

    document.refresh_from_db()
    assert document.scan_status == Status.FAILED
    assert document.scan_error_code == "scanner_unavailable"
    assert document.scan_attempts == 4  # a primeira tentativa e as três novas
    assert not document.file
    assert stored_files(media_dir) == [document.quarantine_file.name]
    assert download(api_client, clinic, document).status_code == 423


def test_antivirus_error_never_releases_the_file(settings, clinic, media_dir):
    document = make_document(clinic)

    with FakeClamd(b"INSTREAM size limit exceeded. ERROR\0") as clamd:
        clamd.configure(settings)
        with pytest.raises(MalwareScannerProtocolError):
            run_task(scan_clinical_document, document.pk)

    document.refresh_from_db()
    assert document.scan_status == Status.FAILED
    assert document.scan_error_code == "scanner_protocol_error"
    assert stored_files(media_dir) == [document.quarantine_file.name]


def test_file_is_released_once_the_antivirus_recovers(settings, api_client, clinic, media_dir):
    document = make_document(clinic)

    with FakeClamd(b"stream: Erro interno ERROR\0", b"stream: OK\0") as clamd:
        clamd.configure(settings)
        run_task(scan_clinical_document, document.pk)

    document.refresh_from_db()
    assert clamd.scanned == [CONTENT, CONTENT]
    assert document.scan_status == Status.CLEAN
    assert document.scan_error_code == ""
    assert not document.quarantine_file
    assert stored_files(media_dir) == [document.file.name]
    assert document.file.name.startswith(f"clinical_documents/{clinic.organization.pk}/{clinic.patient.pk}/")
    response = download(api_client, clinic, document)
    assert response.status_code == 200
    assert b"".join(response.streaming_content) == CONTENT


def test_infected_file_is_rejected_without_a_second_opinion(settings, api_client, clinic, media_dir):
    """Repetir a tarefa não pode reabrir um arquivo rejeitado."""

    document = make_document(clinic)

    with FakeClamd(b"stream: Win.Test.EICAR_HDB-1 FOUND\0", b"stream: OK\0") as clamd:
        clamd.configure(settings)
        run_task(scan_clinical_document, document.pk)
        run_task(scan_clinical_document, document.pk)

    document.refresh_from_db()
    assert len(clamd.scanned) == 1
    assert document.scan_status == Status.INFECTED
    assert document.scan_error_code == "malware_detected"
    assert stored_files(media_dir) == []
    assert download(api_client, clinic, document).status_code == 423


def test_repeated_task_does_not_scan_or_copy_a_released_file_again(settings, clinic, media_dir):
    document = make_document(clinic)

    with FakeClamd(b"stream: OK\0") as clamd:
        clamd.configure(settings)
        run_task(scan_clinical_document, document.pk)
        document.refresh_from_db()
        released_name, scanned_at = document.file.name, document.scanned_at
        run_task(scan_clinical_document, document.pk)

    document.refresh_from_db()
    assert len(clamd.scanned) == 1
    assert document.scan_attempts == 1
    assert (document.file.name, document.scanned_at) == (released_name, scanned_at)
    assert stored_files(media_dir) == [released_name]


def test_missing_quarantine_file_fails_without_retrying(settings, clinic, media_dir):
    document = make_document(clinic)
    (media_dir / document.quarantine_file.name).unlink()

    with FakeClamd(b"stream: OK\0") as clamd:
        clamd.configure(settings)
        with pytest.raises(ClinicalDocumentQuarantineMissing):
            run_task(scan_clinical_document, document.pk)

    document.refresh_from_db()
    assert document.scan_status == Status.FAILED
    assert document.scan_error_code == "quarantine_missing"
    assert document.scan_attempts == 1
    assert not document.file


def test_storage_failure_while_releasing_keeps_the_file_quarantined(settings, clinic, media_dir):
    document = make_document(clinic)

    with FakeClamd(b"stream: OK\0") as clamd:
        clamd.configure(settings)
        with (
            patch.object(FileSystemStorage, "_save", side_effect=OSError("disco cheio")),
            pytest.raises(OSError, match="disco cheio"),
        ):
            run_task(scan_clinical_document, document.pk)

    document.refresh_from_db()
    assert document.scan_status == Status.FAILED
    assert document.scan_error_code == "scan_processing_error"
    assert not document.file
    assert stored_files(media_dir) == [document.quarantine_file.name]


@pytest.mark.parametrize("clean", [True, False], ids=["limpo", "infectado"])
def test_late_verdict_is_discarded_after_the_scan_was_recovered(monkeypatch, clinic, media_dir, clean):
    """O resultado chega depois que a recuperação já deu a análise por travada."""

    document = make_document(clinic)

    def slow_scan(_stream):
        ClinicalDocument.objects.filter(pk=document.pk).update(
            scan_started_at=timezone.now() - timedelta(hours=1)
        )
        assert recover_stuck_document_scans() == 1
        return MalwareScanResult(clean=clean)

    monkeypatch.setattr(clinical_document_scanning, "scan_clinical_file", slow_scan)
    with pytest.raises(ClinicalDocumentScanStateError):
        process_clinical_document_scan(document.pk)

    document.refresh_from_db()
    assert document.scan_status == Status.FAILED
    assert document.scan_error_code == "worker_timeout"
    assert not document.file
    assert stored_files(media_dir) == [document.quarantine_file.name]


# Fila ---------------------------------------------------------------------


def test_dispatch_publishes_only_documents_that_still_need_a_scan(settings, clinic):
    settings.CLINICAL_SCAN_MAX_ATTEMPTS = 3
    pending = make_document(clinic)
    failed = make_document(clinic, scan_status=Status.FAILED, scan_attempts=2)
    make_document(clinic, scan_status=Status.FAILED, scan_attempts=3)
    make_document(clinic, scan_status=Status.SCANNING, scan_attempts=1)
    make_document(clinic, scan_status=Status.INFECTED, scan_attempts=1)
    set_creation_order(pending, failed)

    with patch.object(scan_clinical_document, "apply_async") as publish:
        assert dispatch_pending_document_scans() == 2

    assert [call.kwargs for call in publish.call_args_list] == [
        {"args": [pending.pk], "queue": "uploads"},
        {"args": [failed.pk], "queue": "uploads"},
    ]


def test_dispatch_survives_a_broker_failure_and_respects_the_batch(settings, clinic):
    settings.CLINICAL_SCAN_DISPATCH_BATCH_SIZE = 2
    documents = [make_document(clinic) for _ in range(3)]
    set_creation_order(*documents)

    with patch.object(
        scan_clinical_document, "apply_async", side_effect=[ConnectionError("fila fora do ar"), None]
    ) as publish:
        assert dispatch_pending_document_scans() == 1

    assert [call.kwargs["args"] for call in publish.call_args_list] == [[d.pk] for d in documents[:2]]
    assert set(ClinicalDocument.objects.values_list("scan_status", flat=True)) == {Status.PENDING}


def test_stuck_scan_goes_back_to_the_queue_without_being_released(settings, clinic):
    settings.CLINICAL_SCAN_PROCESSING_TIMEOUT_MINUTES = 5
    now = timezone.now()
    stuck = make_document(
        clinic, scan_status=Status.SCANNING, scan_attempts=1, scan_started_at=now - timedelta(minutes=6)
    )
    running = make_document(
        clinic, scan_status=Status.SCANNING, scan_attempts=1, scan_started_at=now - timedelta(minutes=4)
    )

    assert recover_stuck_document_scans() == 1

    stuck.refresh_from_db()
    running.refresh_from_db()
    assert (stuck.scan_status, stuck.scan_error_code) == (Status.FAILED, "worker_timeout")
    assert not stuck.is_downloadable
    assert running.scan_status == Status.SCANNING
    with patch.object(scan_clinical_document, "apply_async") as publish:
        dispatch_pending_document_scans()
    publish.assert_called_once_with(args=[stuck.pk], queue="uploads")


# Limpeza ------------------------------------------------------------------


def age(document, **delta) -> None:
    """``updated_at`` é automático; só um update direto simula a passagem do tempo."""

    ClinicalDocument.objects.filter(pk=document.pk).update(updated_at=timezone.now() - timedelta(**delta))


def test_cleanup_removes_only_rejected_or_exhausted_files(settings, clinic, media_dir):
    settings.CLINICAL_SCAN_MAX_ATTEMPTS = 3
    settings.CLINICAL_QUARANTINE_RETENTION_HOURS = 24
    infected = make_document(clinic, scan_status=Status.INFECTED)
    exhausted = make_document(clinic, scan_status=Status.FAILED, scan_attempts=3)
    age(exhausted, hours=25)
    kept = [
        make_document(clinic),
        make_document(clinic, scan_status=Status.FAILED, scan_attempts=3),
        make_document(clinic, scan_status=Status.FAILED, scan_attempts=2),
    ]
    age(kept[0], hours=25)
    age(kept[1], hours=23)
    age(kept[2], hours=25)

    assert cleanup_rejected_clinical_documents() == 2
    assert cleanup_rejected_clinical_documents() == 0

    for document in (infected, exhausted):
        document.refresh_from_db()
        assert not document.quarantine_file
    assert stored_files(media_dir) == sorted(document.quarantine_file.name for document in kept)


def test_cleanup_tries_again_when_the_storage_fails(clinic, media_dir):
    document = make_document(clinic, scan_status=Status.INFECTED)
    name = document.quarantine_file.name

    with patch.object(FileSystemStorage, "delete", side_effect=OSError("armazenamento fora do ar")):
        assert cleanup_rejected_clinical_documents() == 0
    document.refresh_from_db()
    assert document.quarantine_file.name == name  # sem a referência, o arquivo ficaria esquecido

    assert cleanup_rejected_clinical_documents() == 1
    assert stored_files(media_dir) == []


def test_cleanup_reaches_old_files_behind_a_full_batch_of_cleaned_ones(clinic, media_dir):
    """Itens já limpos não podem ocupar o lote e deixar bytes rejeitados no disco."""

    forgotten = make_document(clinic, scan_status=Status.INFECTED)
    already_clean = make_document(clinic, content=None, scan_status=Status.INFECTED)
    template = {
        field.attname: getattr(already_clean, field.attname)
        for field in ClinicalDocument._meta.concrete_fields
        if not field.primary_key
    }
    ClinicalDocument.objects.bulk_create([ClinicalDocument(**template) for _ in range(200)])
    set_creation_order(forgotten)

    assert cleanup_rejected_clinical_documents() == 1
    assert stored_files(media_dir) == []
