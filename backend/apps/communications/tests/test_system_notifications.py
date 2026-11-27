"""Notificações internas geradas por eventos do sistema.

Todos os dados são fictícios. Os signals entregam o trabalho depois do commit,
por isso os testes usam ``django_capture_on_commit_callbacks(execute=True)``.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.billing.models import Plan, Subscription
from apps.communications.models import (
    InAppNotification,
    NotificationDelivery,
    NotificationPreference,
    PublicCommunicationActionToken,
)
from apps.communications.services.public_actions import handle_public_action
from apps.communications.services.system_notifications import (
    describe_user_agent,
    notify_overdue_charges,
    notify_trials_ending,
)
from apps.finances.models import FinancialTransaction
from apps.finances.services import register_payment
from apps.organizations.models import Organization, OrganizationMembership
from apps.patients.models import Patient
from apps.scheduling.models import Appointment
from apps.users.models import AuthSession, MFADevice, User

pytestmark = pytest.mark.django_db

CHROME_WINDOWS = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0 Safari/537.36"
)
SAFARI_IPHONE = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
)


def make_user(email: str, full_name: str = "Terapeuta Fictícia") -> User:
    return User.objects.create_user(
        email=email,
        password="SenhaForte123!",
        full_name=full_name,
    )


def make_organization(owner: User, slug: str) -> Organization:
    organization = Organization.objects.create(
        name=f"Clínica {slug}",
        slug=slug,
        organization_type=Organization.Type.CLINIC,
        status=Organization.Status.ACTIVE,
        created_by=owner,
    )
    add_member(organization, owner, OrganizationMembership.Role.THERAPIST, default=True)
    return organization


def add_member(organization, user, role, *, default=False):
    return OrganizationMembership.objects.create(
        organization=organization,
        user=user,
        role=role,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=default,
    )


def make_patient(organization, therapist, cpf="529.982.247-25") -> Patient:
    return Patient.objects.create(
        organization=organization,
        therapist=therapist,
        full_name="Paciente Fictício",
        cpf=cpf,
        birth_date=date(1990, 1, 1),
        gender="N",
        email="paciente-ficticio@example.test",
        phone="21999999999",
        status=Patient.Status.ACTIVE,
    )


def client_for(user, organization) -> APIClient:
    client = APIClient()
    client.force_authenticate(user)
    client.credentials(HTTP_X_ORGANIZATION_ID=str(organization.pk))
    return client


@pytest.fixture
def clinic():
    therapist = make_user("terapeuta.notif@example.test", "Ana Terapeuta")
    receptionist = make_user("recepcao.notif@example.test", "Bruno Recepção")
    organization = make_organization(therapist, "clinica-notif")
    add_member(
        organization,
        receptionist,
        OrganizationMembership.Role.RECEPTIONIST,
        default=True,
    )
    patient = make_patient(organization, therapist)
    return {
        "therapist": therapist,
        "receptionist": receptionist,
        "organization": organization,
        "patient": patient,
    }


def make_appointment(clinic, *, actor, start=None) -> Appointment:
    start = start or timezone.now() + timedelta(days=2)
    return Appointment.objects.create(
        organization=clinic["organization"],
        therapist=clinic["therapist"],
        patient=clinic["patient"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=Decimal("150.00"),
        created_by=actor,
        updated_by=actor,
    )


def notifications_of(user, event_type=None):
    queryset = InAppNotification.objects.filter(recipient=user)
    if event_type:
        queryset = queryset.filter(notification_type=event_type)
    return queryset


# Agenda -----------------------------------------------------------------


def test_team_created_appointment_notifies_therapist_without_patient_name(
    clinic, django_capture_on_commit_callbacks
):
    with django_capture_on_commit_callbacks(execute=True):
        appointment = make_appointment(clinic, actor=clinic["receptionist"])

    notification = notifications_of(
        clinic["therapist"], "appointment.created_by_team"
    ).get()
    assert notification.organization == clinic["organization"]
    assert notification.category == InAppNotification.Category.AGENDA
    assert notification.actor == clinic["receptionist"]
    assert "Bruno" in notification.message
    assert "Paciente" not in notification.title + notification.message
    local = timezone.localtime(appointment.start_time)
    assert notification.internal_url == (
        f"/dashboard/agenda?date={local:%Y-%m-%d}&view=day"
    )
    assert not notifications_of(clinic["receptionist"]).exists()


def test_own_appointment_changes_do_not_notify(
    clinic, django_capture_on_commit_callbacks
):
    with django_capture_on_commit_callbacks(execute=True):
        appointment = make_appointment(clinic, actor=clinic["therapist"])
        appointment.status = Appointment.Status.CANCELLED
        appointment.save()

    assert not notifications_of(clinic["therapist"]).exists()


def test_team_reschedule_and_cancel_notify_once(
    clinic, django_capture_on_commit_callbacks
):
    appointment = make_appointment(clinic, actor=clinic["therapist"])
    receptionist = clinic["receptionist"]

    with django_capture_on_commit_callbacks(execute=True):
        appointment.start_time += timedelta(days=1)
        appointment.end_time += timedelta(days=1)
        appointment.updated_by = receptionist
        appointment.save()
        # Salvar de novo sem mudar o horário não repete o aviso.
        appointment.save()
    with django_capture_on_commit_callbacks(execute=True):
        appointment.status = Appointment.Status.CANCELLED
        appointment.save(update_fields=["status", "updated_by", "updated_at"])
        appointment.save(update_fields=["status", "updated_by", "updated_at"])

    therapist = clinic["therapist"]
    assert notifications_of(therapist, "appointment.rescheduled_by_team").count() == 1
    cancelled = notifications_of(therapist, "appointment.cancelled_by_team").get()
    assert cancelled.priority == InAppNotification.Priority.HIGH


def test_partial_save_without_updated_by_is_not_attributed(
    clinic, django_capture_on_commit_callbacks
):
    appointment = make_appointment(clinic, actor=clinic["receptionist"])
    InAppNotification.objects.all().delete()

    with django_capture_on_commit_callbacks(execute=True):
        appointment.status = Appointment.Status.CANCELLED
        appointment.save(update_fields=["status", "updated_at"])

    assert not notifications_of(clinic["therapist"]).exists()


def test_patient_confirmation_by_public_link_notifies_owner(
    clinic, django_capture_on_commit_callbacks
):
    appointment = make_appointment(clinic, actor=clinic["therapist"])
    _, raw = PublicCommunicationActionToken.issue(
        owner=clinic["therapist"],
        patient=clinic["patient"],
        appointment=appointment,
        purpose=PublicCommunicationActionToken.Purpose.CONFIRM_APPOINTMENT,
        ttl_hours=72,
    )

    with django_capture_on_commit_callbacks(execute=True):
        handle_public_action(raw, "confirm")

    notification = notifications_of(
        clinic["therapist"], "appointment.confirmed_by_patient"
    ).get()
    assert notification.organization == clinic["organization"]
    assert notification.metadata["source"] == "public_link"
    assert "Paciente Fictício" not in notification.message
    assert notification.internal_url.startswith("/dashboard/agenda?date=")
    appointment.refresh_from_db()
    assert appointment.status == Appointment.Status.CONFIRMED


# Financeiro --------------------------------------------------------------


def make_charge(clinic, **kwargs) -> FinancialTransaction:
    defaults = {
        "organization": clinic["organization"],
        "therapist": clinic["therapist"],
        "patient": clinic["patient"],
        "transaction_type": FinancialTransaction.TransactionType.INCOME,
        "amount": Decimal("180.00"),
        "payment_status": FinancialTransaction.PaymentStatus.PENDING,
        "due_date": timezone.localdate() + timedelta(days=5),
    }
    defaults.update(kwargs)
    return FinancialTransaction.objects.create(**defaults)


def test_payment_registered_by_team_notifies_therapist(
    clinic, django_capture_on_commit_callbacks
):
    by_team = make_charge(clinic)
    by_self = make_charge(clinic)

    with django_capture_on_commit_callbacks(execute=True):
        register_payment(
            financial_transaction=by_team,
            payment_method="pix",
            actor=clinic["receptionist"],
        )
        register_payment(
            financial_transaction=by_self,
            payment_method="pix",
            actor=clinic["therapist"],
        )

    notification = notifications_of(
        clinic["therapist"], "financial.payment_received"
    ).get()
    assert "R$ 180,00" in notification.message
    assert notification.category == InAppNotification.Category.FINANCIAL


def test_overdue_charges_notify_once_per_charge_and_respect_tenant(clinic):
    today = timezone.localdate()
    overdue = make_charge(clinic, due_date=today - timedelta(days=2))
    make_charge(clinic, due_date=today - timedelta(days=30))  # fora da janela
    make_charge(
        clinic,
        due_date=today - timedelta(days=1),
        payment_status=FinancialTransaction.PaymentStatus.PAID,
        paid_amount=Decimal("180.00"),
    )
    other_therapist = make_user("outra.notif@example.test", "Carla Outra")
    other_org = make_organization(other_therapist, "outra-clinica")
    other_patient = make_patient(other_org, other_therapist, cpf="111.444.777-35")
    FinancialTransaction.objects.create(
        organization=other_org,
        therapist=other_therapist,
        patient=other_patient,
        transaction_type=FinancialTransaction.TransactionType.INCOME,
        amount=Decimal("90.00"),
        payment_status=FinancialTransaction.PaymentStatus.PENDING,
        due_date=today - timedelta(days=1),
    )

    notify_overdue_charges(today=today)
    notify_overdue_charges(today=today)

    own = notifications_of(clinic["therapist"], "financial.charge_overdue")
    assert own.count() == 1
    assert own.get().metadata["deduplication_key"].endswith(f":{overdue.pk}")
    assert own.get().organization == clinic["organization"]
    other = notifications_of(other_therapist, "financial.charge_overdue").get()
    assert other.organization == other_org
    assert "R$ 90,00" in other.message


# Assinatura do Elo -------------------------------------------------------


def make_subscription(user, **kwargs) -> Subscription:
    plan = Plan.objects.create(
        name="Plano Fictício",
        slug=f"plano-{user.pk}",
        price=Decimal("99.00"),
    )
    defaults = {
        "status": Subscription.Status.TRIALING,
        "trial_ends_at": timezone.now() + timedelta(days=10),
    }
    defaults.update(kwargs)
    return Subscription.objects.create(user=user, plan=plan, **defaults)


def test_subscription_past_due_notifies_owner(
    clinic, django_capture_on_commit_callbacks
):
    subscription = make_subscription(
        clinic["therapist"], status=Subscription.Status.ACTIVE
    )

    with django_capture_on_commit_callbacks(execute=True):
        subscription.status = Subscription.Status.PAST_DUE
        subscription.save()

    notification = notifications_of(
        clinic["therapist"], "billing.subscription_past_due"
    ).get()
    assert notification.category == InAppNotification.Category.BILLING
    assert notification.internal_url == "/dashboard/assinatura"


def test_trial_ending_warns_at_three_days_and_one_day(clinic):
    now = timezone.now()
    subscription = make_subscription(
        clinic["therapist"], trial_ends_at=now + timedelta(days=2, hours=12)
    )

    notify_trials_ending(now=now)
    notify_trials_ending(now=now + timedelta(hours=1))
    assert notifications_of(clinic["therapist"], "billing.trial_ending").count() == 1

    notify_trials_ending(now=subscription.trial_ends_at - timedelta(hours=6))
    warnings = notifications_of(clinic["therapist"], "billing.trial_ending")
    assert warnings.count() == 2
    assert "amanhã" in warnings.first().message


# Segurança ---------------------------------------------------------------


def make_session(user, user_agent: str) -> AuthSession:
    return AuthSession.objects.create(
        user=user,
        refresh_jti=f"jti-{AuthSession.objects.count()}-{user.pk}",
        user_agent=user_agent,
        expires_at=timezone.now() + timedelta(days=7),
    )


def test_new_login_from_unknown_browser_notifies(
    clinic, django_capture_on_commit_callbacks
):
    therapist = clinic["therapist"]
    with django_capture_on_commit_callbacks(execute=True):
        make_session(therapist, CHROME_WINDOWS)  # primeiro acesso: sem aviso
        make_session(therapist, CHROME_WINDOWS)  # mesmo navegador: sem aviso
        make_session(therapist, SAFARI_IPHONE)  # navegador novo

    notification = notifications_of(therapist, "security.new_login").get()
    assert notification.category == InAppNotification.Category.SECURITY
    assert "Safari no iOS" in notification.message
    assert SAFARI_IPHONE not in notification.message


def test_mfa_enabled_and_disabled_notify(clinic, django_capture_on_commit_callbacks):
    therapist = clinic["therapist"]
    device = MFADevice.objects.create(user=therapist, secret="SEGREDOFICTICIO")
    with django_capture_on_commit_callbacks(execute=True):
        device.confirmed_at = timezone.now()
        device.save(update_fields=["confirmed_at"])
    with django_capture_on_commit_callbacks(execute=True):
        MFADevice.objects.filter(user=therapist).delete()

    assert notifications_of(therapist, "security.mfa_enabled").count() == 1
    disabled = notifications_of(therapist, "security.mfa_disabled").get()
    assert disabled.priority == InAppNotification.Priority.HIGH


def test_password_change_notifies_but_hash_upgrade_does_not(
    clinic, django_capture_on_commit_callbacks
):
    therapist = clinic["therapist"]
    with django_capture_on_commit_callbacks(execute=True):
        # Mesmo caminho do upgrade de hash do Django no login.
        therapist.password = therapist.password
        therapist._password = None
        therapist.save(update_fields=["password"])
    assert not notifications_of(therapist, "security.password_changed").exists()

    with django_capture_on_commit_callbacks(execute=True):
        therapist.set_password("OutraSenhaForte456!")
        therapist.save(update_fields=["password"])
    assert notifications_of(therapist, "security.password_changed").count() == 1


def test_security_in_app_cannot_be_disabled(clinic, django_capture_on_commit_callbacks):
    therapist = clinic["therapist"]
    NotificationPreference.objects.update_or_create(
        user=therapist,
        defaults={
            "category_preferences": {"security": {"in_app": False, "email": False}}
        },
    )
    with django_capture_on_commit_callbacks(execute=True):
        make_session(therapist, CHROME_WINDOWS)
        make_session(therapist, SAFARI_IPHONE)

    notification = notifications_of(therapist, "security.new_login").get()
    assert notification.archived_at is None


def test_describe_user_agent_is_generic():
    assert describe_user_agent(CHROME_WINDOWS) == "Chrome no Windows"
    assert describe_user_agent("") == "um dispositivo não identificado"


# Preferências ------------------------------------------------------------


def test_category_preferences_control_in_app_and_email(
    clinic, django_capture_on_commit_callbacks
):
    therapist = clinic["therapist"]
    NotificationPreference.objects.update_or_create(
        user=therapist,
        defaults={
            "category_preferences": {
                "agenda": {"in_app": False, "email": False},
                "financial": {"in_app": False, "email": True},
            }
        },
    )
    with django_capture_on_commit_callbacks(execute=False):
        make_appointment(clinic, actor=clinic["receptionist"])
    with django_capture_on_commit_callbacks(execute=True):
        make_appointment(clinic, actor=clinic["receptionist"])
    notify_overdue_charges()
    charge = make_charge(clinic, due_date=timezone.localdate() - timedelta(days=1))
    notify_overdue_charges()

    assert not notifications_of(therapist, "appointment.created_by_team").exists()
    overdue = notifications_of(therapist, "financial.charge_overdue").get()
    assert overdue.metadata["deduplication_key"].endswith(f":{charge.pk}")
    # Só e-mail: a notificação existe para a entrega, mas não aparece no sino.
    assert overdue.archived_at is not None
    assert overdue.deliveries.filter(
        channel=NotificationDelivery.Channel.EMAIL
    ).exists()
    assert not overdue.deliveries.filter(
        channel=NotificationDelivery.Channel.IN_APP
    ).exists()


def test_preferences_api_locks_security_and_reports_channels(clinic):
    client = client_for(clinic["therapist"], clinic["organization"])

    response = client.patch(
        "/api/v1/communications/notifications/preferences/",
        {
            "category_preferences": {
                "security": {"in_app": False, "email": True},
                "agenda": {"in_app": False, "email": True},
            }
        },
        format="json",
    )

    assert response.status_code == 200
    prefs = response.data["category_preferences"]
    assert prefs["security"] == {
        "in_app": True,
        "email": True,
        "whatsapp": False,
        "push": False,
    }
    assert prefs["agenda"]["in_app"] is False
    assert response.data["locked_channels"] == {"security": ["in_app"]}
    assert response.data["email_available"] is True


# API: isolamento e leitura -----------------------------------------------


def test_notifications_are_isolated_by_organization_and_recipient(clinic):
    therapist = clinic["therapist"]
    second_org = Organization.objects.create(
        name="Segunda clínica",
        slug="segunda-clinica",
        organization_type=Organization.Type.CLINIC,
        status=Organization.Status.ACTIVE,
        created_by=therapist,
    )
    add_member(second_org, therapist, OrganizationMembership.Role.THERAPIST)
    InAppNotification.objects.create(
        organization=clinic["organization"],
        owner=therapist,
        recipient=therapist,
        title="Da primeira clínica",
        message="Aviso administrativo",
        notification_type="system.notice",
    )
    other_clinic_item = InAppNotification.objects.create(
        organization=second_org,
        owner=therapist,
        recipient=therapist,
        title="Da segunda clínica",
        message="Aviso administrativo",
        notification_type="system.notice",
    )
    receptionist_item = InAppNotification.objects.create(
        organization=clinic["organization"],
        owner=clinic["receptionist"],
        recipient=clinic["receptionist"],
        title="Da recepção",
        message="Aviso administrativo",
        notification_type="system.notice",
    )
    client = client_for(therapist, clinic["organization"])

    listing = client.get("/api/v1/communications/notifications/")
    count = client.get("/api/v1/communications/notifications/unread-count/")
    foreign_read = client.post(
        f"/api/v1/communications/notifications/{receptionist_item.public_id}/read/"
    )
    other_org_read = client.post(
        f"/api/v1/communications/notifications/{other_clinic_item.public_id}/read/"
    )

    assert [item["title"] for item in listing.data["results"]] == [
        "Da primeira clínica"
    ]
    assert count.data == {"count": 1}
    assert foreign_read.status_code == 404
    assert other_org_read.status_code == 404
    receptionist_item.refresh_from_db()
    assert receptionist_item.is_read is False


def test_mark_one_and_all_as_read_and_filters(clinic):
    receptionist = clinic["receptionist"]
    first = InAppNotification.objects.create(
        organization=clinic["organization"],
        owner=receptionist,
        recipient=receptionist,
        category=InAppNotification.Category.AGENDA,
        title="Agenda",
        message="Aviso",
        notification_type="system.notice",
    )
    InAppNotification.objects.create(
        organization=clinic["organization"],
        owner=receptionist,
        recipient=receptionist,
        category=InAppNotification.Category.FINANCIAL,
        title="Financeiro",
        message="Aviso",
        notification_type="system.notice",
    )
    # Recepção não tem o módulo de Comunicações, mas vê as próprias notificações.
    client = client_for(receptionist, clinic["organization"])

    read = client.post(f"/api/v1/communications/notifications/{first.public_id}/read/")
    unread_only = client.get(
        "/api/v1/communications/notifications/", {"is_read": "false"}
    )
    agenda_only = client.get(
        "/api/v1/communications/notifications/",
        {"category": "agenda", "start_date": "2026-99-99"},
    )
    read_all = client.post("/api/v1/communications/notifications/read-all/")

    assert read.status_code == 200
    assert read.data["is_read"] is True
    assert [item["title"] for item in unread_only.data["results"]] == ["Financeiro"]
    assert [item["title"] for item in agenda_only.data["results"]] == ["Agenda"]
    assert read_all.data == {"updated": 1}
    assert client.get(
        "/api/v1/communications/notifications/unread-count/"
    ).data == {"count": 0}
