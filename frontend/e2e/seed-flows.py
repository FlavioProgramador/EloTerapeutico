"""Dados fictícios para os E2E de agenda, financeiro e agendamento online.

Rodar a partir de ``backend/`` com ``E2E_FLOWS_PASSWORD`` definida (no CI o
workflow gera uma senha aleatória a cada execução):
``python manage.py shell < ../frontend/e2e/seed-flows.py``.

Cria uma clínica já configurada, uma terapeuta com essa senha, uma paciente
fictícia, a recepção da mesma clínica, dois pacientes do portal (com link de
entrada, sessão, cobrança e formulário), duas pessoas com o teste vencido, dois modelos de declaração (um com a data da sessão), uma sessão passada sem desfecho
e uma grade de agendamento online aberta todos os dias. Não grava
nada em arquivo. Nada aqui é dado real.
"""

import os
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.utils import timezone

from apps.billing.models import BillingOrder, Payment, Plan, PlanPrice, Subscription
from apps.communications.models import PatientPortalAccess, PublicCommunicationActionToken
from apps.communications.models.portal import hash_token
from apps.documents.models import DocumentTemplate
from apps.finances.models import FinancialTransaction
from apps.forms.models import FormField, FormSubmission, TherapeuticForm
from apps.organizations.models import (
    Organization,
    OrganizationMembership,
    OrganizationSettings,
)
from apps.patients.models import Patient
from apps.scheduling.models import Appointment, OnlineBookingProfile, OnlineBookingRequest, OnlineBookingWindow
from apps.users.models import User

EMAIL = "fluxos-e2e@example.test"
SLUG = "clinica-e2e-fluxos"

EMAIL = os.environ.get("E2E_FLOWS_EMAIL", EMAIL)
password = os.environ["E2E_FLOWS_PASSWORD"]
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
# Sem e-mail confirmado, o backend recusa o envio de documentos à paciente.
user.email_verified_at = user.email_verified_at or now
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
        "has_documents": True,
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
# O envio de documento por e-mail precisa do e-mail no cadastro (domínio reservado).
Patient.objects.filter(organization=organization, full_name="Paciente Fictícia E2E").update(
    email="paciente-fluxos-e2e@example.test"
)

# Sessão que já passou sem desfecho (29 dias atrás, 7h): a mais antiga do painel da agenda.
# Volta para "agendada" a cada rodada, para o E2E marcar de novo.
seed_patient = Patient.objects.get(organization=organization, full_name="Paciente Fictícia E2E")
past_start = datetime.combine(
    timezone.localdate() - timedelta(days=29), time(7, 0), tzinfo=timezone.get_current_timezone()
)
past_session, _ = Appointment.objects.get_or_create(
    organization=organization,
    patient=seed_patient,
    therapist=user,
    start_time=past_start,
    defaults={"end_time": past_start + timedelta(minutes=50), "session_value": Decimal("180.00")},
)
Appointment.objects.filter(pk=past_session.pk).update(status=Appointment.Status.SCHEDULED)

DocumentTemplate.objects.update_or_create(
    organization=organization,
    owner=user,
    name="Declaração Fictícia E2E",
    defaults={
        "created_by": user,
        "updated_by": user,
        "category": "Declaração",
        "document_type": DocumentTemplate.DocumentType.DECLARATION,
        "content": (
            "# Declaração\n\nDeclaro que **{{paciente.nome_completo}}** está em acompanhamento.\n\n"
            "{{documento.data_emissao}}."
        ),
        "status": DocumentTemplate.Status.ACTIVE,
        "archived_at": None,
    },
)

# Modelo com a data da sessão: sai pela sessão realizada na agenda.
DocumentTemplate.objects.update_or_create(
    organization=organization,
    owner=user,
    name="Declaração de Comparecimento E2E",
    defaults={
        "created_by": user,
        "updated_by": user,
        "category": "Declaração",
        "document_type": DocumentTemplate.DocumentType.DECLARATION,
        "content": (
            "# Declaração de comparecimento\n\n**{{paciente.nome}}** compareceu em {{sessao.data}}, "
            "das {{sessao.horario}} ({{sessao.modalidade}})."
        ),
        "status": DocumentTemplate.Status.ACTIVE,
        "archived_at": None,
    },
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


def make_user(email, full_name, role):
    person, _ = User.objects.get_or_create(email=email, defaults={"full_name": full_name, "role": role})
    person.is_active = True
    person.failed_login_attempts = 0
    person.locked_until = None
    person.onboarding_completed_at = person.onboarding_completed_at or now
    person.email_verified_at = person.email_verified_at or now
    person.set_password(password)
    person.save()
    return person


# Recepção da mesma clínica: não pode abrir prontuário.
OrganizationMembership.objects.update_or_create(
    organization=organization,
    user=make_user("recepcao-fluxos-e2e@example.test", "Recepção Fictícia E2E", User.Role.THERAPIST),
    defaults={
        "role": OrganizationMembership.Role.RECEPTIONIST,
        "status": OrganizationMembership.Status.ACTIVE,
        "is_default": True,
    },
)

# Um cenário por tentativa do Playwright (a primeira e a repetição do CI).
ATTEMPTS = range(2)

portal_form, _ = TherapeuticForm.objects.get_or_create(
    organization=organization,
    owner=user,
    name="Formulário do Portal E2E",
    defaults={"created_by": user, "updated_by": user},
)
FormField.objects.get_or_create(
    form=portal_form, label="Como foi a sua semana?", defaults={"type": "long_text", "required": True}
)
session_start = datetime.combine(
    timezone.localdate() + timedelta(days=30), time(6, 0), tzinfo=timezone.get_current_timezone()
)
for attempt in ATTEMPTS:
    patient, _ = Patient.objects.update_or_create(
        organization=organization,
        therapist=user,
        full_name=f"Portal Fictício {attempt}",
        defaults={"email": f"portal-{attempt}-e2e@example.test"},
    )
    # Recomeça do zero para o seed poder rodar de novo no mesmo banco.
    FormSubmission.objects.filter(patient=patient).delete()
    FinancialTransaction.objects.filter(patient=patient).delete()
    Appointment.objects.filter(patient=patient).delete()
    PatientPortalAccess.objects.filter(patient=patient).delete()
    start = session_start + timedelta(hours=attempt)
    Appointment.objects.create(
        organization=organization,
        patient=patient,
        therapist=user,
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("180.00"),
    )
    FinancialTransaction.objects.create(
        organization=organization,
        therapist=user,
        patient=patient,
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        category=FinancialTransaction.Category.SESSION,
        amount=Decimal("180.00"),
        due_date=timezone.localdate() + timedelta(days=5),
    )
    submission = FormSubmission.objects.create(
        organization=organization, form=portal_form, owner=user, professional=user, patient=patient
    )
    PublicCommunicationActionToken.issue(
        owner=user,
        patient=patient,
        form_submission=submission,
        purpose=PublicCommunicationActionToken.Purpose.FORM_ACCESS,
    )
    # O token sai da senha aleatória da execução; no banco fica só o hash, como no produto.
    # Um link por arquivo de teste: cada um vale uma vez só.
    for test_file in ("portal", "tarefas"):
        PatientPortalAccess.objects.create(
            organization=organization,
            patient=patient,
            kind=PatientPortalAccess.Kind.LINK,
            token_hash=hash_token(f"{password}-{test_file}-{attempt}"),
            expires_at=now + timedelta(hours=3),
        )

# Marcar sessão pelo portal: paciente próprio, para a sessão criada não aparecer nos outros testes.
for attempt in ATTEMPTS:
    patient, _ = Patient.objects.update_or_create(
        organization=organization,
        therapist=user,
        full_name=f"Marcação Fictícia {attempt}",
        defaults={"email": f"marcar-{attempt}-e2e@example.test"},
    )
    OnlineBookingRequest.objects.filter(patient=patient).delete()
    Appointment.objects.filter(patient=patient).delete()
    PatientPortalAccess.objects.filter(patient=patient).delete()
    PatientPortalAccess.objects.create(
        organization=organization,
        patient=patient,
        kind=PatientPortalAccess.Kind.LINK,
        token_hash=hash_token(f"{password}-marcar-{attempt}"),
        expires_at=now + timedelta(hours=3),
    )

# Assinatura do Elo: plano mensal e pessoas com o teste gratuito vencido.
paid_plan, _ = Plan.objects.get_or_create(
    slug="plano-assinatura-e2e",
    defaults={"name": "Plano Assinatura E2E", "price": Decimal("99.90"), "has_financial": True},
)
PlanPrice.objects.get_or_create(
    slug="plano-assinatura-e2e-mensal",
    defaults={
        "plan": paid_plan,
        "name": "Mensal",
        "total_amount": Decimal("99.90"),
        "billing_interval": PlanPrice.BillingInterval.MONTHLY,
        "billing_model": PlanPrice.BillingModel.RECURRING,
    },
)
for attempt in ATTEMPTS:
    subscriber = make_user(f"assinatura-{attempt}-e2e@example.test", "Assinante Fictícia E2E", User.Role.THERAPIST)
    clinic, _ = Organization.objects.get_or_create(
        slug=f"clinica-assinatura-e2e-{attempt}",
        defaults={
            "name": "Clínica Assinatura E2E",
            "organization_type": Organization.Type.INDIVIDUAL,
            "status": Organization.Status.ACTIVE,
            "created_by": subscriber,
            "onboarding_status": Organization.OnboardingStatus.COMPLETED,
            "onboarding_completed_at": now,
        },
    )
    OrganizationSettings.objects.get_or_create(organization=clinic)
    OrganizationMembership.objects.update_or_create(
        organization=clinic,
        user=subscriber,
        defaults={
            "role": OrganizationMembership.Role.OWNER,
            "status": OrganizationMembership.Status.ACTIVE,
            "is_default": True,
        },
    )
    for model in (Payment, Subscription, BillingOrder):
        model.objects.filter(user=subscriber).delete()
    Subscription.objects.create(
        user=subscriber,
        plan=paid_plan,
        status=Subscription.Status.TRIALING,
        started_at=now - timedelta(days=8),
        trial_ends_at=now - timedelta(days=1),
    )

print("Dados fictícios dos fluxos prontos.")
