"""Dados fictícios para os E2E de agenda, financeiro e agendamento online.

Rodar com ``python manage.py shell < ../frontend/e2e/seed-flows.py``.

Cria uma clínica já configurada, uma terapeuta com senha aleatória, uma
paciente fictícia e uma grade de agendamento online aberta todos os dias. A
senha e o slug vão para ``$GITHUB_ENV`` no CI ou para ``.e2e-flows.env`` (fora
do Git) quando roda local. Nada aqui é dado real.
"""

import os
import secrets
import string
from datetime import time, timedelta
from decimal import Decimal
from pathlib import Path

from django.utils import timezone

from apps.billing.models import Plan, Subscription
from apps.organizations.models import (
    Organization,
    OrganizationMembership,
    OrganizationSettings,
)
from apps.patients.models import Patient
from apps.scheduling.models import OnlineBookingProfile, OnlineBookingWindow
from apps.users.models import User

EMAIL = "fluxos-e2e@example.test"
SLUG = "clinica-e2e-fluxos"

alphabet = string.ascii_letters + string.digits
password = (
    secrets.choice(string.ascii_uppercase)
    + secrets.choice(string.ascii_lowercase)
    + secrets.choice(string.digits)
    + "!"
    + "".join(secrets.choice(alphabet) for _ in range(28))
)
now = timezone.now()

user, _ = User.objects.get_or_create(
    email=EMAIL,
    defaults={"full_name": "Terapeuta Fictícia E2E", "role": User.Role.THERAPIST},
)
user.full_name = "Terapeuta Fictícia E2E"
user.is_active = True
user.failed_login_attempts = 0
user.locked_until = None
user.onboarding_completed_at = user.onboarding_completed_at or now
user.set_password(password)
user.save()

organization, _ = Organization.objects.get_or_create(
    slug=SLUG,
    defaults={
        "name": "Clínica Fictícia E2E",
        "organization_type": Organization.Type.INDIVIDUAL,
        "status": Organization.Status.ACTIVE,
        "created_by": user,
    },
)
organization.onboarding_status = Organization.OnboardingStatus.COMPLETED
organization.onboarding_completed_at = organization.onboarding_completed_at or now
organization.save()
OrganizationSettings.objects.get_or_create(organization=organization)
OrganizationMembership.objects.update_or_create(
    organization=organization,
    user=user,
    defaults={
        "role": OrganizationMembership.Role.OWNER,
        "status": OrganizationMembership.Status.ACTIVE,
        "is_default": True,
    },
)

plan, _ = Plan.objects.get_or_create(
    slug="plano-e2e-fluxos",
    defaults={
        "name": "Plano E2E Fluxos",
        "price": Decimal("99.00"),
        "has_financial": True,
    },
)
if not Subscription.objects.filter(user=user, status=Subscription.Status.ACTIVE).exists():
    Subscription.objects.create(
        user=user,
        plan=plan,
        status=Subscription.Status.ACTIVE,
        started_at=now - timedelta(days=1),
        access_starts_at=now - timedelta(days=1),
        access_ends_at=now + timedelta(days=30),
    )

Patient.objects.get_or_create(
    organization=organization,
    therapist=user,
    full_name="Paciente Fictícia E2E",
    defaults={"session_value": Decimal("180.00")},
)

profile, _ = OnlineBookingProfile.objects.update_or_create(
    organization=organization,
    therapist=user,
    defaults={
        "is_enabled": True,
        "confirmation_mode": OnlineBookingProfile.ConfirmationMode.MANUAL,
        "session_minutes": 50,
        "buffer_minutes": 10,
        "min_notice_hours": 2,
        "max_days_ahead": 14,
        "offer_in_person": True,
        "offer_online": True,
    },
)
profile.windows.all().delete()
OnlineBookingWindow.objects.bulk_create(
    OnlineBookingWindow(
        profile=profile,
        weekday=weekday,
        start_time=time(8, 0),
        end_time=time(20, 0),
    )
    for weekday in range(7)
)

lines = f"E2E_FLOWS_EMAIL={EMAIL}\nE2E_FLOWS_PASSWORD={password}\nE2E_FLOWS_SLUG={SLUG}\n"
# Roda a partir de backend/ (manage.py shell não define __file__).
target = os.environ.get("GITHUB_ENV") or str(Path("..") / "frontend" / "e2e" / ".e2e-flows.env")
with open(target, "a" if os.environ.get("GITHUB_ENV") else "w", encoding="utf-8") as env_file:
    env_file.write(lines)

print("Dados fictícios dos fluxos prontos.")
