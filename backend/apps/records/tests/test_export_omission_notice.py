"""O PDF avisa quando deixa de fora evoluções confidenciais que o solicitante não pode ver."""

import pytest
from django.contrib.auth.models import Permission
from django.utils import timezone
from rest_framework.test import APIClient

from apps.patients.models import Patient
from apps.records.management.commands import run_export_worker
from apps.records.models import Evolution
from apps.records.services import export_processing
from apps.records.treatment_models import ClinicalExport
from apps.users.models import User

pytestmark = [pytest.mark.django_db, pytest.mark.security]

NOTICE = "Este documento não inclui evoluções confidenciais de outros profissionais"
SECRET = "Conteudo confidencial ficticio"


@pytest.fixture
def author():
    return User.objects.create_user(
        email="autor.exportacao@example.test", full_name="Autor Fictício", role=User.Role.THERAPIST
    )


@pytest.fixture
def superuser():
    return User.objects.create_superuser(
        email="super.exportacao@example.test",
        password=None,
        full_name="Superusuário Fictício",
        role=User.Role.ADMIN,
    )


@pytest.fixture
def patient(author):
    patient = Patient.objects.create(full_name="Paciente Fictício", therapist=author, status=Patient.Status.ACTIVE)
    Evolution.objects.create(
        patient=patient,
        created_by=author,
        session_date=timezone.localdate(),
        content=SECRET,
        is_confidential=True,
    )
    return patient


@pytest.fixture
def rendered(monkeypatch):
    """Guarda o HTML entregue ao motor de PDF, que não existe em todo ambiente."""
    pages = []

    class FakeHTML:
        def __init__(self, string, **kwargs):
            pages.append(string)

        def write_pdf(self, target):
            target.write(b"%PDF-1.4 teste")

    for module in ("apps.records.api.views.clinical_views", run_export_worker.__name__, export_processing.__name__):
        monkeypatch.setattr(f"{module}.HTML", FakeHTML)
    return pages


def grant(user, *codenames):
    user.user_permissions.set(Permission.objects.filter(content_type__app_label="records", codename__in=codenames))
    return User.objects.get(pk=user.pk)


def direct_pdf(user, patient):
    client = APIClient()
    client.force_authenticate(user)
    response = client.get(f"/api/v1/records/patients/{patient.pk}/export-pdf/")
    assert response.status_code == 200


def _job(user, patient, status):
    return ClinicalExport.objects.create(
        patient=patient,
        created_by=user,
        export_type="Completo",
        period="Todo o período",
        filename="ficticio.pdf",
        status=status,
    )


def queued_pdf(user, patient):
    job = _job(user, patient, ClinicalExport.Status.PENDING)
    export_processing.process_clinical_export(job.pk, task_id="teste")


def worker_pdf(user, patient):
    job = _job(user, patient, ClinicalExport.Status.PROCESSING)
    run_export_worker.Command().process_job(job)
    assert job.status == ClinicalExport.Status.COMPLETED


exporters = pytest.mark.parametrize("export", [direct_pdf, queued_pdf, worker_pdf])


@exporters
def test_export_only_permission_warns_without_revealing_content(superuser, patient, rendered, export):
    export(grant(superuser, "export_confidential_evolution"), patient)

    assert len(rendered) == 1
    assert SECRET not in rendered[0]
    assert NOTICE in rendered[0]


@exporters
def test_view_and_export_permissions_include_content_without_warning(superuser, patient, rendered, export):
    export(grant(superuser, "export_confidential_evolution", "view_confidential_evolution"), patient)

    assert len(rendered) == 1
    assert SECRET in rendered[0]
    assert NOTICE not in rendered[0]


@exporters
def test_author_exports_own_confidential_without_warning(author, patient, rendered, export):
    export(author, patient)

    assert len(rendered) == 1
    assert SECRET in rendered[0]
    assert NOTICE not in rendered[0]
