"""Exportação do prontuário: geração, falha, travamento, expiração e isolamento."""

from __future__ import annotations

import hashlib
from datetime import date, timedelta
from unittest.mock import patch

import pytest
from celery.exceptions import SoftTimeLimitExceeded
from django.contrib.auth.models import Permission
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.db import OperationalError
from django.urls import reverse
from django.utils import timezone

from apps.core.pdf_engine import PdfRendererUnavailable
from apps.core.tests.celery_tasks import run_task
from apps.organizations.models import OrganizationMembership
from apps.patients.models import Patient
from apps.records.extended_models import EvolutionClinicalData
from apps.records.models import Evolution
from apps.records.services import export_processing
from apps.records.services.export_processing import ExportProcessingError, register_export_failure
from apps.records.tasks import (
    dispatch_pending_exports,
    expire_clinical_exports,
    generate_clinical_export,
    recover_stuck_exports,
)
from apps.records.tests.conftest import set_creation_order, stored_files
from apps.records.treatment_models import ClinicalExport
from apps.users.models import User

pytestmark = pytest.mark.django_db

PDF = b"%PDF-1.4 prontuario ficticio %%EOF"
Status = ClinicalExport.Status


class FakeRenderer:
    """No lugar do WeasyPrint: guarda o HTML recebido e devolve um PDF fixo."""

    def __init__(self):
        self.pages: list[str] = []
        self.url_fetchers = []
        self.failures: list[Exception] = []
        self.always_fail: Exception | None = None
        self.while_rendering = None

    def __call__(self, *, string, url_fetcher):
        self.pages.append(string)
        self.url_fetchers.append(url_fetcher)
        return self

    def write_pdf(self, target) -> None:
        if self.while_rendering:
            self.while_rendering()
        if self.always_fail:
            raise self.always_fail
        if self.failures:
            raise self.failures.pop(0)
        target.write(PDF)


@pytest.fixture
def renderer(monkeypatch):
    fake = FakeRenderer()
    monkeypatch.setattr(export_processing, "HTML", fake)
    return fake


@pytest.fixture
def clinic(make_clinic, media_dir):
    return make_clinic("exportacao")


def make_export(clinic, **fields) -> ClinicalExport:
    return ClinicalExport.objects.create(
        organization=clinic.organization,
        patient=clinic.patient,
        created_by=clinic.therapist,
        export_type="FULL_RECORD",
        filename="prontuario_ficticio.pdf",
        **fields,
    )


def make_finished_export(clinic, *, expires_at, **fields) -> ClinicalExport:
    export = make_export(clinic, status=Status.COMPLETED, expires_at=expires_at, **fields)
    export.file.save(export.filename, ContentFile(PDF))
    return export


def make_evolution(clinic, content: str, *, author=None, patient=None, confidential=False) -> Evolution:
    return Evolution.objects.create(
        organization=clinic.organization,
        patient=patient or clinic.patient,
        content=content,
        session_date=date(2026, 5, 4),
        is_confidential=confidential,
        created_by=author or clinic.therapist,
    )


# Conteúdo e isolamento ----------------------------------------------------


def test_export_is_stored_with_checksum_and_deadline(settings, clinic, renderer, media_dir):
    settings.CLINICAL_EXPORT_RETENTION_HOURS = 6
    evolution = make_evolution(clinic, "Conteudo antigo")
    EvolutionClinicalData.objects.create(
        evolution=evolution,
        therapist_observations="Observacao ficticia",
        interventions="Intervencao ficticia",
        next_steps="Proximo passo ficticio",
        updated_by=clinic.therapist,
    )
    export = make_export(clinic)

    run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert export.status == Status.COMPLETED
    assert export.progress == 100
    assert export.size_bytes == len(PDF)
    assert export.checksum_sha256 == hashlib.sha256(PDF).hexdigest()
    assert export.expires_at - export.completed_at == timedelta(hours=6)
    assert export.file.name.startswith(f"clinical_exports/{clinic.organization.pk}/{clinic.patient.pk}/")
    assert stored_files(media_dir) == [export.file.name]
    for text in ("Observacao ficticia", "Intervencao ficticia", "Proximo passo ficticio"):
        assert text in renderer.pages[0]


def test_export_never_mixes_patients_or_clinics(make_clinic, clinic, renderer):
    other_clinic = make_clinic("vizinha")
    neighbour = Patient.objects.create(
        organization=clinic.organization, therapist=clinic.therapist, full_name="Outro Paciente"
    )
    make_evolution(clinic, "Relato do paciente exportado")
    make_evolution(clinic, "Relato de outro paciente", patient=neighbour)
    make_evolution(other_clinic, "Relato de outra clinica")

    run_task(generate_clinical_export, make_export(clinic).pk)

    page = renderer.pages[0]
    assert "Relato do paciente exportado" in page
    assert "Relato de outro paciente" not in page
    assert "Relato de outra clinica" not in page
    assert other_clinic.patient.full_name not in page


def test_foreign_confidential_evolution_needs_explicit_permission(clinic, renderer):
    colleague = User.objects.create_user(
        email="colega.exportacao@example.test",
        full_name="Colega Ficticia",
        password="SenhaFicticia2026!",
        role=User.Role.THERAPIST,
    )
    OrganizationMembership.objects.create(
        organization=clinic.organization,
        user=colleague,
        role=OrganizationMembership.Role.THERAPIST,
        status=OrganizationMembership.Status.ACTIVE,
    )
    make_evolution(clinic, "Sigilo proprio", confidential=True)
    make_evolution(clinic, "Sigilo da colega", author=colleague, confidential=True)
    make_evolution(clinic, "Relato comum da colega", author=colleague)

    run_task(generate_clinical_export, make_export(clinic).pk)
    clinic.therapist.user_permissions.add(
        Permission.objects.get(codename="view_confidential_evolution", content_type__app_label="records")
    )
    run_task(generate_clinical_export, make_export(clinic).pk)

    without_permission, with_permission = renderer.pages
    assert "Sigilo proprio" in without_permission
    assert "Relato comum da colega" in without_permission
    assert "Sigilo da colega" not in without_permission
    assert "Sigilo da colega" in with_permission


def test_export_escapes_text_and_blocks_external_resources(clinic, renderer):
    Patient.objects.filter(pk=clinic.patient.pk).update(full_name="<img src=x>")
    make_evolution(clinic, "<script>alert(1)</script>")

    run_task(generate_clinical_export, make_export(clinic).pk)

    assert "<img" not in renderer.pages[0]
    assert "<script" not in renderer.pages[0]
    with pytest.raises(ValueError, match="bloqueado"):
        renderer.url_fetchers[0]("http://169.254.169.254/latest/meta-data/")


# Falhas e repetição -------------------------------------------------------


def test_temporary_failure_recovers_and_clears_the_error(clinic, renderer, media_dir):
    renderer.failures = [RuntimeError("falha passageira")]
    export = make_export(clinic)

    run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert len(renderer.pages) == 2
    assert export.status == Status.COMPLETED
    assert (export.retries, export.error_code, export.error_message) == (1, "", "")
    assert stored_files(media_dir) == [export.file.name]


def test_permanent_failure_ends_as_failed_without_file_or_details(clinic, renderer, media_dir):
    renderer.always_fail = RuntimeError("Paciente Exportacao em C:/dados/interno")
    export = make_export(clinic)

    with pytest.raises(RuntimeError):
        run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert len(renderer.pages) == 4  # a primeira tentativa e as três novas
    assert export.status == Status.FAILED
    assert export.completed_at is not None
    assert export.next_attempt_at is None
    assert export.worker_id == ""
    assert not export.file
    assert "Paciente" not in export.error_message
    assert "interno" not in export.error_message
    assert stored_files(media_dir) == []


def test_unavailable_pdf_engine_fails_instead_of_completing(clinic, renderer, media_dir):
    renderer.always_fail = PdfRendererUnavailable("sem Pango")
    export = make_export(clinic)

    with pytest.raises(ExportProcessingError):
        run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert (export.status, export.error_code) == (Status.FAILED, "ExportProcessingError")
    assert stored_files(media_dir) == []


def test_time_limit_fails_at_once_without_new_attempts(clinic, renderer, media_dir):
    renderer.always_fail = SoftTimeLimitExceeded()
    export = make_export(clinic)

    with pytest.raises(SoftTimeLimitExceeded):
        run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert len(renderer.pages) == 1
    assert (export.status, export.error_code) == (Status.FAILED, "SoftTimeLimitExceeded")
    assert stored_files(media_dir) == []


def test_database_failure_after_storing_leaves_no_orphan_file(clinic, renderer, media_dir):
    """O PDF tem o prontuário inteiro; sem linha no banco, nada mais o apagaria."""

    export = make_export(clinic)
    original_save = ClinicalExport.save

    def failing_save(self, *args, **kwargs):
        if self.status == Status.COMPLETED:
            raise OperationalError("banco fora do ar")
        return original_save(self, *args, **kwargs)

    with patch.object(ClinicalExport, "save", failing_save), pytest.raises(OperationalError):
        run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert export.status == Status.FAILED
    assert not export.file
    assert stored_files(media_dir) == []


def test_repeated_task_keeps_the_finished_file(clinic, renderer, media_dir):
    export = make_export(clinic)

    run_task(generate_clinical_export, export.pk)
    export.refresh_from_db()
    first = (export.file.name, export.completed_at, export.expires_at)
    run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert len(renderer.pages) == 1
    assert (export.file.name, export.completed_at, export.expires_at) == first
    assert stored_files(media_dir) == [first[0]]


def test_new_generation_replaces_the_previous_file(clinic, renderer, media_dir):
    """Quem pede de novo uma exportação vencida não deixa a cópia antiga para trás."""

    export = make_finished_export(clinic, expires_at=timezone.now() - timedelta(hours=1))
    old_name = export.file.name
    ClinicalExport.objects.filter(pk=export.pk).update(status=Status.PENDING)

    run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert export.status == Status.COMPLETED
    assert export.expires_at > timezone.now()
    assert export.file.name != old_name
    assert stored_files(media_dir) == [export.file.name]


@pytest.mark.parametrize("status", [Status.CANCELLED, Status.EXPIRED, Status.FAILED])
def test_closed_export_is_not_generated_again(clinic, renderer, status):
    export = make_export(clinic, status=status)

    run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert renderer.pages == []
    assert export.status == status


def test_export_cancelled_while_rendering_is_not_stored(clinic, renderer, media_dir):
    export = make_export(clinic)
    renderer.while_rendering = lambda: ClinicalExport.objects.filter(pk=export.pk).update(
        status=Status.CANCELLED
    )

    run_task(generate_clinical_export, export.pk)

    export.refresh_from_db()
    assert export.status == Status.CANCELLED
    assert stored_files(media_dir) == []


def test_only_one_worker_generates_until_the_other_times_out(settings, clinic, renderer):
    settings.CLINICAL_EXPORT_PROCESSING_TIMEOUT_MINUTES = 15
    export = make_export(
        clinic, status=Status.PROCESSING, worker_id="outro-worker", started_at=timezone.now() - timedelta(minutes=14)
    )

    run_task(generate_clinical_export, export.pk, task_id="este-worker")
    export.refresh_from_db()
    assert renderer.pages == []
    assert (export.status, export.worker_id) == (Status.PROCESSING, "outro-worker")

    ClinicalExport.objects.filter(pk=export.pk).update(started_at=timezone.now() - timedelta(minutes=16))
    run_task(generate_clinical_export, export.pk, task_id="este-worker")
    export.refresh_from_db()
    assert (export.status, export.worker_id) == (Status.COMPLETED, "este-worker")


@pytest.mark.parametrize("status", [Status.COMPLETED, Status.EXPIRED, Status.CANCELLED])
def test_late_failure_does_not_reopen_a_closed_export(clinic, status):
    export = make_export(clinic, status=status)

    register_export_failure(export.pk, exception=RuntimeError("atrasada"), final=False)

    export.refresh_from_db()
    assert (export.status, export.retries, export.error_code) == (status, 0, "")


# Fila ---------------------------------------------------------------------


def test_dispatch_reserves_each_due_export_once(settings, clinic):
    settings.CLINICAL_EXPORT_DISPATCH_BATCH_SIZE = 2
    now = timezone.now()
    due = [make_export(clinic), make_export(clinic, next_attempt_at=now - timedelta(seconds=1))]
    waiting = make_export(clinic, next_attempt_at=now + timedelta(minutes=5))
    beyond_batch = make_export(clinic)
    make_export(clinic, status=Status.FAILED)
    set_creation_order(*due, beyond_batch)

    with patch.object(generate_clinical_export, "apply_async") as publish:
        assert dispatch_pending_exports() == 2
        assert dispatch_pending_exports() == 1
        assert dispatch_pending_exports() == 0

    published = [call.kwargs for call in publish.call_args_list]
    assert [item["args"] for item in published] == [[due[0].pk], [due[1].pk], [beyond_batch.pk]]
    assert {item["queue"] for item in published} == {"exports"}
    for export, item in zip([*due, beyond_batch], published, strict=True):
        export.refresh_from_db()
        # A tarefa publicada precisa ser a dona da reserva para poder gerar.
        assert (export.status, export.worker_id) == (Status.PROCESSING, item["task_id"])
    waiting.refresh_from_db()
    assert waiting.status == Status.PENDING


def test_dispatch_returns_the_export_to_the_queue_when_the_broker_fails(clinic):
    export = make_export(clinic)

    with patch.object(generate_clinical_export, "apply_async", side_effect=ConnectionError("fila fora do ar")):
        assert dispatch_pending_exports() == 0

    export.refresh_from_db()
    assert export.status == Status.PENDING
    assert export.worker_id == ""
    assert export.next_attempt_at > timezone.now()


def test_stuck_export_is_retried_until_the_limit(settings, clinic):
    settings.CLINICAL_EXPORT_PROCESSING_TIMEOUT_MINUTES = 15
    settings.CLINICAL_EXPORT_MAX_RETRIES = 3
    now = timezone.now()
    old = {"status": Status.PROCESSING, "worker_id": "worker-morto", "progress": 10}
    stuck = make_export(clinic, retries=2, started_at=now - timedelta(minutes=16), **old)
    exhausted = make_export(clinic, retries=3, started_at=now - timedelta(minutes=16), **old)
    running = make_export(clinic, retries=0, started_at=now - timedelta(minutes=14), **old)

    assert recover_stuck_exports() == {"recovered": 1, "failed": 1}
    assert recover_stuck_exports() == {"recovered": 0, "failed": 0}

    for export in (stuck, exhausted, running):
        export.refresh_from_db()
    assert (stuck.status, stuck.retries, stuck.worker_id, stuck.started_at) == (Status.PENDING, 3, "", None)
    assert stuck.next_attempt_at > now
    assert (exhausted.status, exhausted.error_code) == (Status.FAILED, "WorkerTimeout")
    assert exhausted.completed_at is not None
    assert (running.status, running.worker_id) == (Status.PROCESSING, "worker-morto")


# Expiração ----------------------------------------------------------------


def test_expired_export_loses_the_file_and_the_link(clinic, media_dir):
    now = timezone.now()
    expired = make_finished_export(clinic, expires_at=now - timedelta(seconds=1), download_url="/baixar/")
    valid = make_finished_export(clinic, expires_at=now + timedelta(hours=1), download_url="/baixar/")

    assert expire_clinical_exports() == 1
    assert expire_clinical_exports() == 0

    expired.refresh_from_db()
    valid.refresh_from_db()
    assert (expired.status, expired.download_url) == (Status.EXPIRED, "")
    assert not expired.file
    assert valid.status == Status.COMPLETED
    assert stored_files(media_dir) == [valid.file.name]


def test_expiration_tries_again_when_the_storage_fails(clinic, media_dir):
    export = make_finished_export(clinic, expires_at=timezone.now() - timedelta(minutes=1))
    name = export.file.name

    with patch.object(FileSystemStorage, "delete", side_effect=OSError("armazenamento fora do ar")):
        assert expire_clinical_exports() == 0
    export.refresh_from_db()
    # Marcar como expirada aqui faria o PDF ser esquecido no disco.
    assert (export.status, export.file.name) == (Status.COMPLETED, name)

    assert expire_clinical_exports() == 1
    assert stored_files(media_dir) == []


def test_file_is_removed_even_if_the_download_expired_it_first(api_client, clinic, media_dir):
    """O download recusa o arquivo vencido antes de a limpeza periódica passar."""

    export = make_finished_export(clinic, expires_at=timezone.now() - timedelta(minutes=1))
    api_client.force_authenticate(clinic.therapist)

    response = api_client.get(reverse("export-download", kwargs={"pk": export.pk}))
    assert response.status_code == 410

    assert expire_clinical_exports() == 1
    assert expire_clinical_exports() == 0
    export.refresh_from_db()
    assert export.status == Status.EXPIRED
    assert not export.file
    assert stored_files(media_dir) == []


def test_export_generated_again_during_the_cleanup_keeps_the_new_file(clinic, renderer, media_dir):
    """O novo pedido termina depois da consulta da limpeza e antes da trava."""

    export = make_finished_export(clinic, expires_at=timezone.now() - timedelta(minutes=1))
    ClinicalExport.objects.filter(pk=export.pk).update(status=Status.EXPIRED)
    lock = ClinicalExport.objects.select_for_update

    def regenerate_then_lock(*args, **kwargs):
        interruption.stop()
        ClinicalExport.objects.filter(pk=export.pk).update(status=Status.PENDING)
        run_task(generate_clinical_export, export.pk)
        return lock(*args, **kwargs)

    interruption = patch.object(ClinicalExport.objects, "select_for_update", side_effect=regenerate_then_lock)
    interruption.start()
    try:
        assert expire_clinical_exports() == 0
    finally:
        patch.stopall()

    export.refresh_from_db()
    assert len(renderer.pages) == 1
    assert export.status == Status.COMPLETED
    assert stored_files(media_dir) == [export.file.name]
