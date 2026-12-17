from __future__ import annotations

from datetime import date
from io import StringIO

import pytest
from django.contrib.auth import authenticate
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from apps.finances.models import FinancialTransaction
from apps.organizations.demo import data
from apps.organizations.demo import seed as demo_seed
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.scheduling.models import Appointment, AppointmentRecurrence
from apps.users.models import User

pytestmark = pytest.mark.django_db(transaction=True)


def run(tmp_path, settings):
    settings.DEBUG = True
    out = StringIO()
    target = tmp_path / "acessos.env"
    call_command("seed_demo_clinic", "--credentials-file", str(target), stdout=out)
    return out.getvalue(), target.read_text(encoding="utf-8")


def test_refuses_to_run_without_debug(tmp_path, settings):
    settings.DEBUG = False
    with pytest.raises(CommandError, match="DEBUG"):
        call_command("seed_demo_clinic", "--credentials-file", str(tmp_path / "x.env"))
    assert not Organization.objects.filter(slug=data.ORG_SLUG).exists()


def test_creates_clinic_team_and_data(tmp_path, settings):
    output, credentials = run(tmp_path, settings)

    organization = Organization.objects.get(slug=data.ORG_SLUG)
    assert organization.onboarding_status == Organization.OnboardingStatus.COMPLETED
    roles = dict(OrganizationMembership.objects.filter(organization=organization).values_list("user__email", "role"))
    assert roles == {person.email: person.org_role for person in data.PEOPLE}
    suspended = OrganizationMembership.objects.get(organization=organization, user__email=f"diego@{data.DOMAIN}")
    assert suspended.status == OrganizationMembership.Status.SUSPENDED

    assert Patient.objects.filter(organization=organization).count() == len(data.PATIENTS)
    assert Appointment.objects.filter(organization=organization, status="completed").exists()
    assert Appointment.objects.filter(organization=organization, status__in=["scheduled", "confirmed"]).exists()
    assert Evolution.objects.filter(organization=organization, is_confidential=True).count() == 1
    incomes = FinancialTransaction.objects.filter(organization=organization, transaction_type="income")
    assert {"paid", "partial", "pending"} <= set(incomes.values_list("payment_status", flat=True))
    assert FinancialTransaction.objects.filter(organization=organization, transaction_type="expense").count() == 15
    # Pagamentos nunca no futuro; sessões recorrentes ligadas à série.
    assert not FinancialTransaction.objects.filter(organization=organization, paid_at__gt=timezone.now()).exists()
    recurring = Appointment.objects.filter(organization=organization, is_recurring=True)
    assert not recurring.filter(recurrence__isnull=True).exists()
    assert AppointmentRecurrence.objects.filter(organization=organization).count() == len(
        [seed for seed in data.PATIENTS if seed.slot]
    )

    # Cada senha do arquivo funciona, e nenhuma aparece na saída do comando.
    pairs = []
    email = None
    for line in credentials.splitlines():
        if line.startswith("EMAIL="):
            email = line.removeprefix("EMAIL=")
        elif line.startswith("SENHA="):
            pairs.append((email, line.removeprefix("SENHA=")))
    assert len(pairs) == len(data.PEOPLE)
    for email, password in pairs:
        assert password not in output
        assert authenticate(email=email, password=password) is not None


def test_second_run_is_refused_without_changes(tmp_path, settings):
    run(tmp_path, settings)
    total = Patient.objects.count()
    with pytest.raises(CommandError, match="já existe"):
        run(tmp_path, settings)
    assert Patient.objects.count() == total


def test_credentials_file_failure_creates_nothing(tmp_path, settings):
    settings.DEBUG = True
    blocker = tmp_path / "arquivo"
    blocker.write_text("não é pasta", encoding="utf-8")
    with pytest.raises(CommandError, match="Nada foi criado"):
        call_command("seed_demo_clinic", "--credentials-file", str(blocker / "acessos.env"))
    assert not User.objects.filter(email__endswith=f"@{data.DOMAIN}").exists()
    assert not Organization.objects.filter(slug=data.ORG_SLUG).exists()
    # Depois de corrigir o caminho, roda normalmente.
    run(tmp_path, settings)


def test_runs_on_a_leap_day():
    result = demo_seed.seed_demo_clinic(today=date(2028, 2, 29))
    assert Patient.objects.filter(organization=result.organization, birth_date__isnull=False).count() == len(
        data.PATIENTS
    )


def test_failure_after_users_removes_them(tmp_path, settings, monkeypatch):
    def broken(*args, **kwargs):
        raise RuntimeError("falha simulada")

    monkeypatch.setattr(demo_seed, "_populate", broken)
    settings.DEBUG = True
    with pytest.raises(RuntimeError):
        call_command("seed_demo_clinic", "--credentials-file", str(tmp_path / "x.env"))
    assert not User.objects.filter(email__endswith=f"@{data.DOMAIN}").exists()
    assert not Organization.objects.filter(slug=data.ORG_SLUG).exists()
