"""Cria a clínica de demonstração com equipe, pacientes, agenda, prontuário e financeiro.

Uso exclusivo em desenvolvimento (o comando ``seed_demo_clinic`` recusa rodar
com ``DEBUG`` desligado). Todos os dados são inventados; ver ``data.py``.

Os usuários são gravados antes do restante, cada um na própria transação: o
sinal que prepara comunicações roda no commit e falharia para papéis sem
acesso a comunicações se a vaga na clínica já existisse. Os canais são
preparados depois, só para quem pode usá-los. Se o restante falhar, os usuários
criados aqui são removidos.
"""

from __future__ import annotations

import random
import secrets
import string
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.billing.models import Plan, Subscription
from apps.communications.services import ensure_default_automations, ensure_default_channels
from apps.finances.models import ExpenseCategory, FinancialTransaction, Supplier
from apps.finances.services.appointment_charges import create_transaction_for_appointment
from apps.finances.services.catalogs import seed_finance_catalogs
from apps.organizations.models import Organization, OrganizationMembership, ProfessionalProfile
from apps.organizations.permissions import has_capability
from apps.organizations.services.onboarding import complete_onboarding
from apps.organizations.services.organizations import create_organization
from apps.patients.models import Patient
from apps.records.models import Evolution
from apps.scheduling.models import Appointment, AppointmentRecurrence, Room, ServiceType
from apps.scheduling.services.catalogs import seed_agenda_catalogs
from apps.users.models import User

from . import data

SUBSCRIPTION_DAYS = 180
WEEKS_BACK = 6
WEEKS_AHEAD = 3
STEP_BY_FREQUENCY = {"weekly": 1, "biweekly": 2, "monthly": 4}
RULE_BY_STEP = {1: "WEEKLY", 2: "BIWEEKLY", 4: "MONTHLY"}
FREQUENCY_BY_STEP = {1: "weekly", 2: "biweekly", 4: "monthly"}


class DemoClinicExists(Exception):
    """A clínica ou algum dos usuários de demonstração já existe."""


@dataclass
class SeedResult:
    organization: Organization
    credentials: list[tuple[str, str, str]]  # (descrição, e-mail, senha)
    counts: Counter = field(default_factory=Counter)


def random_password() -> str:
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(14)) + f"#{secrets.randbelow(90) + 10}"


def seed_demo_clinic(
    *,
    today: date | None = None,
    password_factory: Callable[[], str] = random_password,
    rng_seed: int = 20261215,
    on_seeded: Callable[[SeedResult], None] | None = None,
) -> SeedResult:
    emails = [person.email for person in data.PEOPLE]
    if Organization.objects.filter(slug=data.ORG_SLUG).exists() or User.objects.filter(email__in=emails).exists():
        raise DemoClinicExists(
            f"A clínica de demonstração ({data.ORG_SLUG}) ou um dos usuários @{data.DOMAIN} já existe."
        )

    now = timezone.now()
    today = today or timezone.localdate()
    # Sorteia só dados fictícios (idades, horários, textos); as senhas usam `secrets`.
    rng = random.Random(rng_seed)  # nosec B311
    users, credentials = _create_users(now=now, password_factory=password_factory)
    try:
        with transaction.atomic():
            result = SeedResult(organization=_create_organization(users, now), credentials=credentials)
            _populate(result, users=users, now=now, today=today, rng=rng)
            # Ainda dentro da transação: se guardar os acessos falhar, nada fica
            # gravado e o comando pode rodar de novo.
            if on_seeded is not None:
                on_seeded(result)
    except BaseException:
        User.objects.filter(pk__in=[user.pk for user in users.values()]).delete()
        raise
    _prepare_communications(result.organization)
    result.counts["perfis"] = len(users)
    return result


# ── Equipe e clínica ─────────────────────────────────────────────────────────


def _create_users(*, now, password_factory) -> tuple[dict[str, User], list[tuple[str, str, str]]]:
    users: dict[str, User] = {}
    credentials = []
    for person in data.PEOPLE:
        password = password_factory()
        with transaction.atomic():
            users[person.key] = User.objects.create_user(
                email=person.email,
                password=password,
                full_name=person.full_name,
                display_name=person.full_name.split()[0],
                profession=person.profession,
                specialty=person.specialty,
                council_type="CRP" if person.crp_number else "",
                crp_number=person.crp_number,
                clinic_name=data.ORG_NAME,
                default_session_value=Decimal("200.00"),
                default_modality="hybrid",
                email_verified_at=now,
                terms_accepted_at=now,
                privacy_accepted_at=now,
                onboarding_completed_at=now,
            )
        credentials.append((person.label, person.email, password))
    return users, credentials


def _create_organization(users: dict[str, User], now) -> Organization:
    owner_person = data.PEOPLE[0]
    owner = users[owner_person.key]
    organization = create_organization(
        actor=owner,
        data={
            "name": data.ORG_NAME,
            "legal_name": f"{data.ORG_NAME} Ltda. (fictícia)",
            "organization_type": Organization.Type.CLINIC,
            "email": f"contato@{data.DOMAIN}",
            "timezone": "America/Sao_Paulo",
        },
    )
    for person in data.PEOPLE[1:]:
        user = users[person.key]
        membership = OrganizationMembership.objects.create(
            organization=organization,
            user=user,
            role=person.org_role,
            status=person.status,
            is_default=True,
            invited_by=owner,
            joined_at=now,
        )
        if person.crp_number:
            ProfessionalProfile.objects.create(
                membership=membership,
                display_name=user.display_name,
                professional_title=user.profession,
                council_type="CRP",
                council_number=user.crp_number,
                specialties=[user.specialty] if user.specialty else [],
                public_email=user.email,
                default_session_value=Decimal("200.00"),
                accepts_online=True,
                accepts_in_person=True,
            )
    owner_membership = OrganizationMembership.objects.get(organization=organization, user=owner)
    complete_onboarding(actor=owner, organization=organization, membership=owner_membership)

    # Assinatura só local: não passa pelo gateway.
    plan = Plan.objects.filter(slug="premium").first() or Plan.objects.filter(is_active=True).first()
    if plan is not None:
        end = now + timedelta(days=SUBSCRIPTION_DAYS)
        Subscription.objects.create(
            user=owner,
            plan=plan,
            status=Subscription.Status.ACTIVE,
            started_at=now,
            access_starts_at=now,
            access_ends_at=end,
            current_period_start=now,
            current_period_end=end,
        )
    return organization


def _prepare_communications(organization: Organization) -> None:
    memberships = OrganizationMembership.objects.filter(
        organization=organization, status=OrganizationMembership.Status.ACTIVE
    ).select_related("user")
    for membership in memberships:
        if has_capability(membership, "communications.manage"):
            ensure_default_channels(membership.user, organization=organization)
            ensure_default_automations(membership.user, organization=organization)


# ── Dados da clínica ─────────────────────────────────────────────────────────


def _populate(result: SeedResult, *, users, now, today, rng) -> None:
    organization = result.organization
    if not ServiceType.objects.filter(organization=organization).exists():
        seed_agenda_catalogs(organization)
    if not ExpenseCategory.objects.filter(organization=organization).exists():
        seed_finance_catalogs(organization)

    rooms = [Room.objects.create(organization=organization, **room) for room in data.ROOMS]
    patients = _create_patients(organization, users=users, now=now, today=today, rng=rng)
    result.counts["pacientes"] = len(patients)
    appointments = _create_appointments(organization, patients, users=users, rooms=rooms, now=now, today=today, rng=rng)
    result.counts["sessões"] = len(appointments)
    finished = [item for item in appointments if item.status in ("completed", "missed")]
    result.counts["evoluções"] = _create_evolutions(organization, finished, now=now, rng=rng)
    result.counts["receitas"] = _create_charges(finished, now=now, rng=rng)
    result.counts["despesas"] = _create_expenses(organization, owner=users[data.PEOPLE[0].key], today=today, rng=rng)


def _create_patients(organization, *, users, now, today, rng) -> list[tuple[Patient, data.PatientSeed]]:
    created = []
    for index, seed in enumerate(data.PATIENTS, start=1):
        first_name = seed.full_name.split()[0].lower()
        patient = Patient.objects.create(
            organization=organization,
            therapist=users[seed.therapist_key],
            full_name=seed.full_name,
            # Conta em dias: today.replace(year=...) quebra quando hoje é 29 de fevereiro.
            birth_date=today - timedelta(days=rng.randint(19 * 365, 62 * 365)),
            treatment_start_date=today - timedelta(days=rng.randint(60, 420)),
            gender=rng.choice(["F", "M", "N"]),
            email=f"{first_name}.paciente{index}@example.test",
            phone=f"(11) 90000-{index:04d}",
            whatsapp=f"(11) 90000-{index:04d}",
            status=seed.status,
            modality=seed.modality,
            session_value=seed.session_value,
            planned_frequency=seed.frequency,
            payer_type="insurance" if seed.insurance else "private",
            insurance_name=seed.insurance,
            referral_source=rng.choice(["Indicação", "Instagram", "Site", "Convênio"]),
            consent_terms_accepted=True,
            consent_at=now - timedelta(days=30),
            emergency_contact_name="Contato Fictício",
            emergency_contact_relationship="Familiar",
            emergency_contact_phone=f"(11) 98888-{index:04d}",
            is_active=seed.status not in ("inactive", "archived"),
            notes="Cadastro fictício para testes.",
        )
        created.append((patient, seed))
    return created


def _create_appointments(organization, patients, *, users, rooms, now, today, rng) -> list[Appointment]:
    tz = timezone.get_current_timezone()
    in_person_room = {"marina": rooms[0], "rafael": rooms[1]}
    virtual_room = rooms[2]
    services = {s.kind: s for s in ServiceType.objects.filter(organization=organization, is_system=True)}
    reception = users["julia"]
    monday = today - timedelta(days=today.weekday())
    created = []
    for patient, seed in patients:
        if seed.slot is None:
            continue
        weekday, hour = seed.slot
        step = STEP_BY_FREQUENCY.get(seed.frequency, 1)
        first_week = -1 if seed.status == "evaluation" else -WEEKS_BACK
        last_week = 0 if seed.status == "waiting_return" else WEEKS_AHEAD
        kind = "assessment" if seed.status == "evaluation" else "psychotherapy"
        weeks = range(first_week, last_week + 1, step)
        room = in_person_room.get(seed.therapist_key, rooms[0])
        recurrence = AppointmentRecurrence.objects.create(
            organization=organization,
            patient=patient,
            therapist=patient.therapist,
            frequency=FREQUENCY_BY_STEP[step],
            weekdays=[weekday],
            starts_on=monday + timedelta(weeks=first_week, days=weekday),
            # Quem aguarda retorno teve a série encerrada na última sessão.
            ends_on=monday + timedelta(weeks=weeks[-1], days=weekday) if seed.status == "waiting_return" else None,
            max_occurrences=len(weeks),
            start_time=time(hour),
            duration_minutes=50,
            timezone_name=str(tz),
            modality="online" if seed.modality == "online" else "in_person",
            appointment_type=kind,
            service_type=services.get(kind),
            room=virtual_room if seed.modality == "online" else room,
            session_value=patient.session_value,
            status=(
                AppointmentRecurrence.Status.ENDED
                if seed.status == "waiting_return"
                else AppointmentRecurrence.Status.ACTIVE
            ),
            created_by=reception,
        )
        for week in weeks:
            start = datetime.combine(monday + timedelta(weeks=week, days=weekday), time(hour), tzinfo=tz)
            online = seed.modality == "online" or (seed.modality == "hybrid" and week % 2 == 0)
            if start < now:
                status = rng.choices(["completed", "missed", "cancelled"], weights=[85, 8, 7])[0]
            else:
                status = "confirmed" if week == 0 or (week == 1 and rng.random() < 0.5) else "scheduled"
            created.append(
                Appointment.objects.create(
                    organization=organization,
                    patient=patient,
                    therapist=patient.therapist,
                    start_time=start,
                    end_time=start + timedelta(minutes=50),
                    duration_minutes=50,
                    status=status,
                    modality="online" if online else "in_person",
                    appointment_type=kind,
                    service_type=services.get(kind),
                    room=virtual_room if online else room,
                    session_value=patient.session_value,
                    origin="recurrence",
                    is_recurring=True,
                    recurrence_rule=RULE_BY_STEP[step],
                    recurrence=recurrence,
                    cancellation_reason="Paciente avisou com antecedência." if status == "cancelled" else "",
                    created_by=reception,
                    updated_by=reception,
                )
            )
    return created


def _create_evolutions(organization, finished, *, now, rng) -> int:
    tz = timezone.get_current_timezone()
    confidential_done = False
    total = 0
    for appointment in finished:
        if appointment.status != "completed":
            continue
        confidential = not confidential_done and appointment.patient.full_name == data.CONFIDENTIAL_PATIENT
        locked = appointment.start_time < now - timedelta(days=14)
        Evolution.objects.create(
            organization=organization,
            patient=appointment.patient,
            appointment=appointment,
            created_by=appointment.therapist,
            content=data.CONFIDENTIAL_TEXT if confidential else rng.choice(data.EVOLUTION_TEXTS),
            session_date=appointment.start_time.astimezone(tz).date(),
            is_confidential=confidential,
            is_locked=locked,
            locked_at=appointment.start_time + timedelta(days=1) if locked else None,
        )
        confidential_done = confidential_done or confidential
        total += 1
    return total


def _create_charges(finished, *, now, rng) -> int:
    fields = ["payment_status", "paid_amount", "paid_at", "payment_method", "updated_at"]
    pending = []
    for appointment in finished:
        charge = create_transaction_for_appointment(appointment=appointment)
        if appointment.status == "missed":
            charge.description = f"Falta sem aviso — {appointment.patient.display_name}"
            charge.save(update_fields=["description", "updated_at"])
            pending.append(charge)
        elif (now - appointment.start_time).days > 10 or rng.random() < 0.5:
            charge.payment_status = FinancialTransaction.PaymentStatus.PAID
            charge.paid_amount = charge.amount
            charge.paid_at = _paid_at(appointment, hours=rng.choice([1, 2, 24, 72]), now=now)
            charge.payment_method = rng.choice(["pix", "pix", "pix", "credit_card", "debit_card", "cash"])
            charge.save(update_fields=fields)
        else:
            pending.append(charge)
    # Um pagamento parcial, para testar esse estado.
    if pending:
        charge = pending[-1]
        charge.payment_status = FinancialTransaction.PaymentStatus.PARTIAL
        charge.paid_amount = (charge.amount / 2).quantize(Decimal("0.01"))
        charge.paid_at = _paid_at(charge.appointment, hours=1, now=now)
        charge.payment_method = "pix"
        charge.save(update_fields=fields)
    return len(finished)


def _paid_at(appointment, *, hours: int, now):
    """Pagamento algumas horas depois da sessão, nunca no futuro."""

    return min(appointment.start_time + timedelta(hours=hours), now)


def _create_expenses(organization, *, owner, today, rng) -> int:
    tz = timezone.get_current_timezone()
    categories = {c.name: c for c in ExpenseCategory.objects.filter(organization=organization)}
    first_of_month = today.replace(day=1)
    months = [first_of_month]
    for _ in range(2):
        months.insert(0, (months[0] - timedelta(days=1)).replace(day=1))
    total = 0
    for supplier_name, category_name, category, description, fixed_amount, due_day in data.MONTHLY_BILLS:
        expense_category = categories.get(category_name)
        supplier = Supplier.objects.create(organization=organization, name=supplier_name, category=expense_category)
        for month in months:
            due = month.replace(day=due_day)
            amount = fixed_amount or Decimal(rng.randint(180, 420)) + Decimal("0.50")
            paid = due < today
            FinancialTransaction.objects.create(
                organization=organization,
                therapist=owner,
                transaction_type=FinancialTransaction.TransactionType.EXPENSE,
                category=category,
                source="recurrence" if fixed_amount else "manual",
                amount=amount,
                paid_amount=amount if paid else Decimal("0"),
                payment_status="paid" if paid else "pending",
                payment_method=("boleto" if fixed_amount else "pix") if paid else "uninformed",
                due_date=due,
                paid_at=datetime.combine(due, time(10), tzinfo=tz) if paid else None,
                description=f"{description} — {due:%m/%Y}",
                expense_category=expense_category,
                supplier=supplier,
                is_recurring=bool(fixed_amount),
                recurrence_frequency="monthly" if fixed_amount else "",
            )
            total += 1
    return total
