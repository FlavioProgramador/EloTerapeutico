"""Convites da equipe: consulta pública, motivos de recusa e e-mail."""

from __future__ import annotations

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.communications.models import Communication
from apps.organizations.models import Organization, OrganizationInvitation, OrganizationMembership
from apps.organizations.services.invitations import create_invitation, revoke_invitation
from apps.users.models import User

pytestmark = pytest.mark.django_db


def create_user(email: str) -> User:
    return User.objects.create_user(
        email=email,
        full_name=email.split("@", 1)[0].title(),
        password="TestPass2026!",
        role=User.Role.THERAPIST,
        email_verified_at=timezone.now(),
    )


def create_organization(*, owner: User, name: str):
    organization = Organization.objects.create(
        name=name,
        slug=f"{name.lower().replace(' ', '-')}-{owner.pk}",
        organization_type=Organization.Type.INDIVIDUAL,
        created_by=owner,
    )
    membership = OrganizationMembership.objects.create(
        organization=organization,
        user=owner,
        role=OrganizationMembership.Role.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    return organization, membership
PREVIEW = "/api/v1/organizations/invitations/preview/"
ACCEPT = "/api/v1/organizations/invitations/accept/"


@pytest.fixture
def invite(django_capture_on_commit_callbacks):
    owner = create_user("dono.convite@example.test")
    owner.full_name = "Dona Ficticia"
    owner.save(update_fields=["full_name"])
    organization, _ = create_organization(owner=owner, name="Clinica Convite")
    with django_capture_on_commit_callbacks(execute=True):
        invitation, token = create_invitation(
            actor=owner,
            organization=organization,
            email="convidada@example.test",
            role=OrganizationMembership.Role.RECEPTIONIST,
        )
    return {"owner": owner, "organization": organization, "invitation": invitation, "token": token}


def _client(user=None):
    client = APIClient()
    if user is not None:
        client.force_authenticate(user)
    return client


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=False)
def test_preview_works_without_login_and_masks_email(invite):
    data = _client().post(PREVIEW, format="json", data={"token": invite["token"]}).data
    assert data["status"] == "pending"
    assert data["organization_name"] == "Clinica Convite"
    assert data["invited_by"] == "Dona Ficticia"
    assert data["role_label"] == "Recepcionista"
    assert "convidada@example.test" not in str(data)
    assert data["email_masked"].endswith("@example.test")
    assert data["signed_in_as"] is None


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=False)
def test_preview_flags_wrong_account_and_unknown_token(invite):
    other = create_user("outra.pessoa@example.test")
    data = _client(other).post(PREVIEW, format="json", data={"token": invite["token"]}).data
    assert data["matches_current_user"] is False
    assert _client().post(PREVIEW, format="json", data={"token": "x" * 40}).data == {"status": "invalid"}


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=False)
def test_accept_explains_why_it_was_refused(invite):
    other = create_user("outra.pessoa@example.test")
    wrong = _client(other).post(ACCEPT, {"token": invite["token"]}, format="json")
    assert wrong.status_code == 403

    revoke_invitation(actor=invite["owner"], invitation=invite["invitation"])
    invited = create_user("convidada@example.test")
    revoked = _client(invited).post(ACCEPT, {"token": invite["token"]}, format="json")
    assert revoked.status_code == 410
    assert _client().post(PREVIEW, format="json", data={"token": invite["token"]}).data["status"] == "revoked"


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=False)
def test_right_account_accepts_once(invite):
    invited = create_user("convidada@example.test")
    assert _client(invited).post(PREVIEW, format="json", data={"token": invite["token"]}).data["matches_current_user"] is True
    response = _client(invited).post(ACCEPT, {"token": invite["token"]}, format="json")
    assert response.status_code == 200
    assert OrganizationMembership.objects.filter(
        organization=invite["organization"], user=invited, role=OrganizationMembership.Role.RECEPTIONIST
    ).exists()
    again = _client(invited).post(ACCEPT, {"token": invite["token"]}, format="json")
    assert again.status_code == 409
    assert OrganizationInvitation.objects.get(pk=invite["invitation"].pk).status == "accepted"


def test_invitation_email_has_branded_html(invite):
    email = Communication.objects.get(source_object_id=str(invite["invitation"].pk))
    assert "Dona Ficticia convidou você" in email.subject
    assert "Aceitar convite" in email.body_html
    assert "Recepcionista" in email.body_html
    assert f"/convites/aceitar/{invite['token']}" in email.body


# ── Convidado sem assinatura própria (cobrança ligada) ───────────────────────

REGISTER = "/api/v1/auth/register/"
CONTEXT = "/api/v1/patients/"  # rota comum, sujeita à assinatura
ENTITLEMENT = "/api/v1/billing/entitlement/"


def _give_owner_trial(owner, *, days: int = 5):
    from datetime import timedelta

    from django.utils import timezone

    from apps.billing.models import Plan, Subscription

    plan = Plan.objects.create(name="Plano Equipe", slug=f"plano-equipe-{owner.pk}", price="99.90")
    return Subscription.objects.create(
        user=owner,
        plan=plan,
        status=Subscription.Status.TRIALING,
        trial_ends_at=timezone.now() + timedelta(days=days),
    )


def _bearer(access: str) -> APIClient:
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
    return client


def _signup_payload(token: str, email: str = "convidada@example.test") -> dict:
    return {
        "invitation_token": token,
        "email": email,
        "full_name": "Pessoa Convidada",
        "password": "Convite#Teste2026",
        "password_confirm": "Convite#Teste2026",
        "terms_accepted": True,
        "privacy_accepted": True,
    }


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=True)
def test_invited_signup_joins_team_and_uses_clinic_subscription(invite):
    _give_owner_trial(invite["owner"])
    response = APIClient().post(REGISTER, _signup_payload(invite["token"]), format="json")
    assert response.status_code == 201, response.data
    assert response.data["next"] == "/dashboard"
    assert response.data["subscription"] is None

    user = User.objects.get(email="convidada@example.test")
    assert user.email_verified_at is not None
    assert OrganizationMembership.objects.filter(
        organization=invite["organization"], user=user, role=OrganizationMembership.Role.RECEPTIONIST, status="active"
    ).exists()

    client = _bearer(response.data["tokens"]["access"])
    entitlement = client.get(ENTITLEMENT).data
    assert entitlement["allowed"] is True
    assert entitlement["code"] == "TEAM_ACCESS"
    assert entitlement["onboarding_required"] is False
    assert client.get(CONTEXT).status_code == 200


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=True)
def test_invited_signup_refuses_other_email(invite):
    response = APIClient().post(
        REGISTER, _signup_payload(invite["token"], email="intrusa@example.test"), format="json"
    )
    assert response.status_code == 400
    assert not User.objects.filter(email="intrusa@example.test").exists()
    assert OrganizationInvitation.objects.get(pk=invite["invitation"].pk).status == "pending"


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=True)
def test_existing_account_without_plan_can_accept_and_then_work(invite):
    from apps.users.services.sessions import issue_token_pair

    _give_owner_trial(invite["owner"])
    invited = create_user("convidada@example.test")
    client = _bearer(issue_token_pair(user=invited, request=None)["access"])

    assert client.get(CONTEXT).status_code == 402
    assert client.post(PREVIEW, {"token": invite["token"]}, format="json").data["matches_current_user"] is True
    assert client.post(ACCEPT, {"token": invite["token"]}, format="json").status_code == 200
    assert client.get(CONTEXT).status_code == 200


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=True)
def test_team_loses_access_when_clinic_subscription_ends(invite):
    from apps.users.services.sessions import issue_token_pair

    subscription = _give_owner_trial(invite["owner"])
    response = APIClient().post(REGISTER, _signup_payload(invite["token"]), format="json")
    client = _bearer(response.data["tokens"]["access"])
    assert client.get(CONTEXT).status_code == 200

    subscription.status = subscription.Status.EXPIRED
    subscription.save(update_fields=["status"])
    assert client.get(CONTEXT).status_code == 402

    # E quem não pertence a nenhuma equipe continua precisando de plano.
    loner = create_user("sem.equipe@example.test")
    assert _bearer(issue_token_pair(user=loner, request=None)["access"]).get(CONTEXT).status_code == 402
