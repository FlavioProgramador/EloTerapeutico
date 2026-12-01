"""Encerrar conta: só o proprietário, com senha e nome, e com 30 dias para desistir. Dados fictícios."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from django.core import mail
from django.core.cache import cache
from django.utils import timezone

from apps.billing.models import Plan, Subscription
from apps.communications.tests.test_system_notifications import add_member, client_for, make_organization, make_user
from apps.organizations.admin import ClosureForm
from apps.organizations.models import Organization, OrganizationClosureRequest, OrganizationMembership

pytestmark = pytest.mark.django_db

PASSWORD = "senha-ficticia-forte-1"  # nosec B105


@pytest.fixture(autouse=True)
def _clean_rate_limit():
    cache.clear()


def promote(organization):
    OrganizationMembership.objects.filter(organization=organization).update(role=OrganizationMembership.Role.OWNER)
    return organization


@pytest.fixture
def clinic():
    owner = make_user("dona.encerrar@example.test", "Ana Dona")
    owner.set_password(PASSWORD)
    owner.save(update_fields=["password"])
    organization = promote(make_organization(owner, "clinica-encerrar"))
    return {
        "owner": owner,
        "organization": organization,
        "api": client_for(owner, organization),
        "url": f"/api/v1/organizations/{organization.pk}/closure/",
    }


def ask(clinic, **extra):
    payload = {"name": clinic["organization"].name, "password": PASSWORD, **extra}
    return clinic["api"].post(clinic["url"], payload, format="json")


def subscribe(owner, status="ACTIVE"):
    plan = Plan.objects.create(name="Plano fictício", slug="plano-ficticio-encerrar", price=Decimal("10"))
    return Subscription.objects.create(user=owner, plan=plan, status=status)


def test_request_needs_the_password_and_the_name(clinic):
    wrong = ask(clinic, password="outra")
    assert wrong.status_code == 400 and "password" in wrong.json()["error"]["details"]
    other = ask(clinic, name="Outra clínica")
    assert other.status_code == 400 and "name" in other.json()["error"]["details"]
    assert ask(clinic, password="").status_code == 400
    assert not OrganizationClosureRequest.objects.exists()


def test_request_keeps_everything_and_warns_the_privacy_contact(
    clinic, settings, django_capture_on_commit_callbacks
):
    settings.PRIVACY_CONTACT_EMAIL = "privacidade@example.test"
    with django_capture_on_commit_callbacks(execute=True):
        response = ask(clinic, name=f"  {clinic['organization'].name.upper()} ", reason="Motivo sigiloso")
    assert response.status_code == 201, response.content
    closure = OrganizationClosureRequest.objects.get()
    assert closure.effective_at.date() == (timezone.now() + timedelta(days=30)).date()
    clinic["organization"].refresh_from_db()
    assert clinic["organization"].status == Organization.Status.ACTIVE
    # O e-mail não leva nome nem motivo.
    body = mail.outbox[0].body
    assert clinic["organization"].name not in body and "sigiloso" not in body
    assert ask(clinic).status_code == 400  # um pedido por vez


@pytest.mark.parametrize("role", ["ADMIN", "THERAPIST", "FINANCE", "RECEPTIONIST"])
def test_only_the_owner_sees_or_asks(clinic, role):
    member = make_user(f"{role.lower()}.encerrar@example.test", "Bruno Equipe")
    add_member(clinic["organization"], member, getattr(OrganizationMembership.Role, role), default=True)
    api = client_for(member, clinic["organization"])
    assert api.get(clinic["url"]).status_code == 403
    assert api.post(clinic["url"], {"name": clinic["organization"].name}, format="json").status_code == 403
    assert api.delete(clinic["url"]).status_code == 403


def test_owner_of_another_clinic_is_refused(clinic):
    stranger = make_user("fora.encerrar@example.test", "Clara Fora")
    api = client_for(stranger, promote(make_organization(stranger, "outra-encerrar")))
    assert api.get(clinic["url"]).status_code in {403, 404}
    assert api.delete(clinic["url"]).status_code in {403, 404}


def test_account_without_password_confirms_only_the_name(clinic):
    clinic["owner"].set_unusable_password()
    clinic["owner"].save(update_fields=["password"])
    api = client_for(clinic["owner"], clinic["organization"])
    assert api.get(clinic["url"]).json()["requires_password"] is False
    assert api.post(clinic["url"], {"name": "errado"}, format="json").status_code == 400
    assert api.post(clinic["url"], {"name": clinic["organization"].name}, format="json").status_code == 201


def test_renewal_stops_and_comes_back(clinic):
    subscription = subscribe(clinic["owner"])
    assert ask(clinic).json()["renewal_canceled"] is True
    subscription.refresh_from_db()
    assert subscription.cancel_at_period_end and subscription.status == "ACTIVE"
    response = clinic["api"].delete(clinic["url"])
    assert response.json()["renewal_resumed"] is True and response.json()["pending"] is False
    subscription.refresh_from_db()
    assert not subscription.cancel_at_period_end
    assert clinic["api"].delete(clinic["url"]).status_code == 400
    assert ask(clinic).status_code == 201  # pode pedir de novo


def test_giving_up_does_not_undo_a_previous_cancellation(clinic):
    subscription = subscribe(clinic["owner"])
    subscription.cancel_at_period_end = True
    subscription.save(update_fields=["cancel_at_period_end"])
    assert ask(clinic).json()["renewal_canceled"] is False
    clinic["api"].delete(clinic["url"])
    subscription.refresh_from_db()
    assert subscription.cancel_at_period_end


def test_trial_has_nothing_to_cancel(clinic):
    subscribe(clinic["owner"], status="TRIALING")
    assert ask(clinic).json()["renewal_canceled"] is False


def test_renewal_continues_when_there_is_another_clinic(clinic):
    subscription = subscribe(clinic["owner"])
    second = Organization.objects.create(name="Segunda", slug="segunda-encerrar", created_by=clinic["owner"])
    add_member(second, clinic["owner"], OrganizationMembership.Role.OWNER, default=False)
    assert ask(clinic).json()["renewal_canceled"] is False
    subscription.refresh_from_db()
    assert not subscription.cancel_at_period_end


def build_form():
    from django.forms import modelform_factory

    return modelform_factory(OrganizationClosureRequest, form=ClosureForm, fields=["status", "resolution_note"])


@pytest.mark.parametrize(("days", "status", "valid"), [(1, "completed", False), (-1, "completed", True), (-1, "canceled", False)])
def test_admin_waits_for_the_deadline(clinic, days, status, valid):
    closure = OrganizationClosureRequest.objects.create(
        organization=clinic["organization"],
        requested_by=clinic["owner"],
        effective_at=timezone.now() + timedelta(days=days),
    )
    form = build_form()(data={"status": status, "resolution_note": ""}, instance=closure)
    assert form.is_valid() is valid
