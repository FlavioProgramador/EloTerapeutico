"""Cenário de duas clínicas para o E2E de isolamento (``multi-tenant.spec.ts``).

Roda depois de ``seed-telemedicine.py``: a clínica A é a clínica padrão do
usuário E2E. Cria a clínica B, de outra dona, com paciente, sessão, cobrança e
evolução, e uma recepcionista na clínica A. Todos os dados são fictícios; as
senhas são a mesma senha efêmera do usuário E2E. Os ids vão para o ambiente
(``GITHUB_ENV`` no CI, ou ``E2E_ENV_FILE`` localmente).
"""

import os
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.billing.models import Plan, Subscription
from apps.finances.models import FinancialTransaction
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.scheduling.models import Appointment
from apps.users.models import User

password = os.environ["E2E_USER_PASSWORD"]
now = timezone.now()
plan = Plan.objects.filter(slug="plano-e2e-telemedicina").first() or Plan.objects.create(
    name="Plano E2E Isolamento", slug="plano-e2e-isolamento", price=Decimal("99.00")
)


def person(email: str, name: str) -> User:
    user, _ = User.objects.get_or_create(
        email=email, defaults={"full_name": name, "role": User.Role.THERAPIST, "is_active": True}
    )
    user.set_password(password)
    user.save()
    Subscription.objects.get_or_create(
        user=user,
        plan=plan,
        defaults={
            "status": Subscription.Status.ACTIVE,
            "started_at": now - timedelta(days=1),
            "access_starts_at": now - timedelta(days=1),
            "access_ends_at": now + timedelta(days=30),
        },
    )
    return user


owner_a = User.objects.get(email=os.environ["E2E_USER_EMAIL"])
clinic_a = OrganizationMembership.objects.get(user=owner_a, is_default=True).organization
# Sem onboarding concluído, o painel manda para /onboarding e a tela não abre.
Organization.objects.filter(pk=clinic_a.pk).update(
    onboarding_status=Organization.OnboardingStatus.COMPLETED,
    onboarding_completed_at=timezone.now(),
)
patient_a = Patient.objects.create(organization=clinic_a, therapist=owner_a, full_name="Paciente E2E Clínica A")
Evolution.objects.create(
    organization=clinic_a,
    patient=patient_a,
    created_by=owner_a,
    content="Evolução fictícia da clínica A.",
    session_date=now.date(),
)

reception_a = person("e2e.recepcao@example.test", "Recepção E2E")
OrganizationMembership.objects.create(
    organization=clinic_a,
    user=reception_a,
    role=OrganizationMembership.Role.RECEPTIONIST,
    status=OrganizationMembership.Status.ACTIVE,
    is_default=True,
)

owner_b = person("e2e.outra-clinica@example.test", "Dona da Outra Clínica")
clinic_b = Organization.objects.create(
    name="Clínica E2E B",
    slug="clinica-e2e-b",
    organization_type=Organization.Type.CLINIC,
    status=Organization.Status.ACTIVE,
    created_by=owner_b,
    onboarding_status=Organization.OnboardingStatus.COMPLETED,
    onboarding_completed_at=timezone.now(),
)
OrganizationMembership.objects.create(
    organization=clinic_b,
    user=owner_b,
    role=OrganizationMembership.Role.OWNER,
    status=OrganizationMembership.Status.ACTIVE,
    is_default=True,
)
patient_b = Patient.objects.create(organization=clinic_b, therapist=owner_b, full_name="Paciente Sigiloso Clínica B")
start = now + timedelta(days=2)
appointment_b = Appointment.objects.create(
    organization=clinic_b,
    patient=patient_b,
    therapist=owner_b,
    start_time=start,
    end_time=start + timedelta(minutes=50),
    session_value=Decimal("180.00"),
    created_by=owner_b,
    updated_by=owner_b,
)
charge_b = FinancialTransaction.objects.create(
    organization=clinic_b,
    therapist=owner_b,
    patient=patient_b,
    transaction_type="income",
    amount=Decimal("180.00"),
    payment_status="pending",
    due_date=now.date() + timedelta(days=5),
)
evolution_b = Evolution.objects.create(
    organization=clinic_b,
    patient=patient_b,
    created_by=owner_b,
    content="Evolução fictícia da clínica B.",
    session_date=now.date(),
)

values = {
    "E2E_RECEPTION_EMAIL": reception_a.email,
    "E2E_OTHER_OWNER_EMAIL": owner_b.email,
    "E2E_CLINIC_A_ID": str(clinic_a.pk),
    "E2E_CLINIC_B_ID": str(clinic_b.pk),
    "E2E_PATIENT_A_ID": str(patient_a.pk),
    "E2E_PATIENT_B_ID": str(patient_b.pk),
    "E2E_PATIENT_B_NAME": patient_b.full_name,
    "E2E_APPOINTMENT_B_ID": str(appointment_b.pk),
    "E2E_CHARGE_B_ID": str(charge_b.pk),
    "E2E_EVOLUTION_B_ID": str(evolution_b.pk),
}
target = os.environ.get("GITHUB_ENV") or os.environ.get("E2E_ENV_FILE", ".e2e-tenant.env")
with open(target, "a", encoding="utf-8") as env_file:
    for key, value in values.items():
        env_file.write(f"{key}={value}\n")
