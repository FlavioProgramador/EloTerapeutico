"""Verificação em duas etapas exigida pela clínica, com autenticação real (JWT)."""

from __future__ import annotations

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.audit.models import AuditLog
from apps.communications.models import Communication
from apps.communications.services import create_communication
from apps.communications.tests.test_system_notifications import (
    add_member,
    make_organization,
    make_patient,
    make_user,
)
from apps.core.tests.test_role_leaks import MARKS, clinic, leaks  # noqa: F401 -- fixture e varredura
from apps.organizations.models import OrganizationMembership, OrganizationSettings
from apps.organizations.permissions import (
    CLINICAL_CAPABILITIES,
    CLINICAL_ROLES,
    ROLE_CAPABILITIES,
    capability_q,
    effective_capabilities,
    has_capability,
)
from apps.records.models import Evolution
from apps.users.models import MFADevice, SocialAccount, User
from apps.users.services import mfa
from apps.users.services.sessions import issue_token_pair
from apps.users.services.social_auth import OAuthIdentity, resolve_identity

pytestmark = pytest.mark.django_db

Role = OrganizationMembership.Role
PATIENTS = "/api/v1/patients/"
CONTEXT = "/api/v1/organizations/context/"


@pytest.fixture(autouse=True)
def _tenant_as_in_production(settings):
    settings.TENANT_ENFORCEMENT_ENABLED = True
    settings.AUTH_REQUIRE_SESSION_CLAIM = True


def _client(tokens, organization=None) -> APIClient:
    client = APIClient()
    headers = {"HTTP_AUTHORIZATION": f"Bearer {tokens['access']}"}
    if organization is not None:
        headers["HTTP_X_ORGANIZATION_ID"] = str(organization.pk)
    client.credentials(**headers)
    return client


def _session(user, organization=None) -> APIClient:
    return _client(issue_token_pair(user=user), organization)


def _enable_totp(user) -> None:
    MFADevice.objects.create(user=user, secret=mfa.generate_secret(), confirmed_at=timezone.now())


def _setup_totp(client, password="SenhaForte123!"):
    setup = client.post("/api/v1/auth/mfa/setup/", {"password": password}, format="json")
    assert setup.status_code == 200, setup.data
    code = mfa.totp_at(setup.data["secret"], mfa.current_step())
    confirmed = client.post("/api/v1/auth/mfa/confirm/", {"code": code}, format="json")
    assert confirmed.status_code == 200, confirmed.data


def _url(organization, suffix="security/") -> str:
    return f"/api/v1/organizations/{organization.pk}/{suffix}"


def _require_mfa(organization, value=True) -> None:
    OrganizationSettings.objects.update_or_create(organization=organization, defaults={"require_mfa": value})


def _code(response) -> str:
    return response.json()["error"]["code"]


@pytest.fixture
def team():
    owner = make_user("dona.mfa@example.test", "Dona Fictícia")
    organization = make_organization(owner, "clinica-mfa")
    OrganizationMembership.objects.filter(organization=organization, user=owner).update(role=Role.OWNER)
    return {"owner": owner, "organization": organization}


def _member(organization, role, *, default=True) -> User:
    user = make_user(f"{role}.mfa@example.test", f"Pessoa {role}")
    add_member(organization, user, role, default=default)
    return user


# --- Quem liga e o que fica registrado --------------------------------------------


def test_policy_starts_off_and_nothing_changes(team):
    therapist = _member(team["organization"], Role.THERAPIST)
    assert _session(therapist, team["organization"]).get(PATIENTS).status_code == 200
    state = _session(team["owner"], team["organization"]).get(_url(team["organization"])).json()
    assert state == {"require_mfa": False, "own_mfa_enabled": False, "members_without_mfa": 2}


@pytest.mark.parametrize(
    ("role", "expected"),
    [
        (Role.OWNER, 200),
        (Role.ADMIN, 200),
        (Role.THERAPIST, 403),
        (Role.RECEPTIONIST, 403),
        (Role.FINANCE, 403),
        (Role.VIEWER, 403),
    ],
)
def test_only_owner_and_admin_change_the_policy(team, role, expected):
    user = _member(team["organization"], role)
    _enable_totp(user)
    client = _session(user, team["organization"])
    assert client.get(_url(team["organization"])).status_code == expected
    assert client.patch(_url(team["organization"]), {"require_mfa": True}, format="json").status_code == expected
    assert OrganizationSettings.objects.filter(require_mfa=True).exists() is (expected == 200)


def test_other_clinic_cannot_see_or_change_the_policy(team):
    stranger = make_user("fora.mfa@example.test")
    _enable_totp(stranger)
    client = _session(stranger, make_organization(stranger, "outra-mfa"))
    assert client.get(_url(team["organization"])).status_code == 404
    assert client.patch(_url(team["organization"]), {"require_mfa": True}, format="json").status_code == 404


def test_general_settings_route_does_not_change_the_policy(team):
    client = _session(team["owner"], team["organization"])
    response = client.patch(_url(team["organization"], "settings/"), {"require_mfa": True}, format="json")
    assert response.status_code == 200
    assert not OrganizationSettings.objects.filter(require_mfa=True).exists()


def test_owner_without_totp_is_told_to_enable_it_first_and_keeps_access(team):
    client = _session(team["owner"], team["organization"])
    refused = client.patch(_url(team["organization"]), {"require_mfa": True}, format="json")
    assert refused.status_code == 409
    assert _code(refused) == "OWN_MFA_REQUIRED"
    assert client.get(PATIENTS).status_code == 200

    _setup_totp(client)
    accepted = client.patch(_url(team["organization"]), {"require_mfa": True}, format="json")
    assert accepted.status_code == 200
    assert accepted.json() == {"require_mfa": True, "own_mfa_enabled": True, "members_without_mfa": 0}
    assert client.get(PATIENTS).status_code == 200


def test_changes_are_audited_once_each(team, django_capture_on_commit_callbacks):
    _enable_totp(team["owner"])
    # Com outra clínica ativa, o registro ainda fica na que mudou.
    other = make_organization(make_user("dono.outra@example.test"), "clinica-outra")
    add_member(other, team["owner"], Role.THERAPIST)
    client = _session(team["owner"], other)
    for value in (True, True, False):
        with django_capture_on_commit_callbacks(execute=True):
            client.patch(_url(team["organization"]), {"require_mfa": value}, format="json")
    logs = AuditLog.objects.filter(object_repr__startswith="Exigência de verificação").order_by("pk")
    assert [log.object_repr.rsplit(" ", 1)[1] for log in logs] == ["ligada", "desligada"]
    assert {(log.user_id, log.organization_id) for log in logs} == {(team["owner"].pk, team["organization"].pk)}


# --- Quem é alcançado -------------------------------------------------------------


@pytest.mark.parametrize(
    ("role", "blocked"),
    [
        (Role.OWNER, True),
        (Role.ADMIN, True),
        (Role.THERAPIST, True),
        (Role.RECEPTIONIST, False),
        (Role.FINANCE, False),
        (Role.VIEWER, False),
    ],
)
def test_policy_reaches_only_roles_with_clinical_access(team, role, blocked):
    user = _member(team["organization"], role)
    client = _session(user, team["organization"])
    _require_mfa(team["organization"])
    assert client.get(PATIENTS).status_code == (403 if blocked else 200)
    assert client.get(CONTEXT).json()["active_membership"]["mfa_setup_required"] is blocked


def test_open_session_can_only_set_up_totp_or_leave(team):
    therapist = _member(team["organization"], Role.THERAPIST)
    tokens = issue_token_pair(user=therapist)
    client = _client(tokens, team["organization"])
    assert client.get(PATIENTS).status_code == 200

    _require_mfa(team["organization"])

    for path in (PATIENTS, "/api/v1/scheduling/appointments/", "/api/v1/finances/", _url(team["organization"], "")):
        blocked = client.get(path)
        assert blocked.status_code == 403, path
        assert _code(blocked) == "MFA_SETUP_REQUIRED", path
    assert client.post(PATIENTS, {"full_name": "Paciente"}, format="json").status_code == 403

    # O mínimo para a tela carregar, ativar o TOTP ou sair.
    for path in ("/api/v1/auth/me/", CONTEXT, "/api/v1/auth/mfa/", "/api/v1/auth/sessions/", "/api/v1/billing/entitlement/"):
        assert client.get(path).status_code == 200, path
    leaving = _session(therapist, team["organization"])
    assert leaving.post("/api/v1/auth/logout-all/").status_code == 200

    again = _session(therapist, team["organization"])
    _setup_totp(again)
    # A mesma sessão segue valendo: o código acabou de ser conferido.
    assert again.get(PATIENTS).status_code == 200
    assert again.get(CONTEXT).json()["active_membership"]["mfa_setup_required"] is False


def test_password_login_enters_but_does_not_reach_the_clinic(team):
    _member(team["organization"], Role.THERAPIST)
    _require_mfa(team["organization"])
    login = APIClient().post(
        "/api/v1/auth/login/", {"email": "therapist.mfa@example.test", "password": "SenhaForte123!"}, format="json"
    )
    assert login.status_code == 200
    assert _code(_client(login.data, team["organization"]).get(PATIENTS)) == "MFA_SETUP_REQUIRED"


@pytest.mark.parametrize("provider", ["google", "microsoft"])
def test_social_login_does_not_skip_the_policy(team, provider):
    therapist = User.objects.create_user(email="social.mfa@example.test", password=None, full_name="Pessoa Social")
    add_member(team["organization"], therapist, Role.THERAPIST, default=True)
    SocialAccount.objects.create(user=therapist, provider=provider, subject="sub-mfa", email=therapist.email)
    identity = OAuthIdentity(
        provider=provider, subject="sub-mfa", email=therapist.email, email_verified=True, full_name="Pessoa Social"
    )
    _require_mfa(team["organization"])

    result = resolve_identity(identity, request=None)
    assert result["status"] == "authenticated"
    client = _client(result, team["organization"])
    assert _code(client.get(PATIENTS)) == "MFA_SETUP_REQUIRED"
    # Conta sem senha local também consegue configurar.
    _setup_totp(client, password="")
    assert client.get(PATIENTS).status_code == 200
    assert resolve_identity(identity, request=None)["status"] == "mfa_required"


def test_turning_totp_off_brings_the_block_back_without_a_dead_end(team):
    _enable_totp(team["owner"])
    client = _session(team["owner"], team["organization"])
    _require_mfa(team["organization"])
    assert client.get(PATIENTS).status_code == 200
    MFADevice.objects.filter(user=team["owner"]).delete()
    assert _code(client.get(PATIENTS)) == "MFA_SETUP_REQUIRED"
    # Sem o segundo fator, uma sessão roubada também não desliga a exigência.
    assert client.patch(_url(team["organization"]), {"require_mfa": False}, format="json").status_code == 403
    _setup_totp(client)
    assert client.patch(_url(team["organization"]), {"require_mfa": False}, format="json").status_code == 200


def test_setup_that_was_never_confirmed_does_not_count(team):
    MFADevice.objects.create(user=team["owner"], secret=mfa.generate_secret())
    _require_mfa(team["organization"])
    assert _session(team["owner"], team["organization"]).get(PATIENTS).status_code == 403


@override_settings(BILLING_REQUIRE_SUBSCRIPTION=True)
def test_securing_the_account_does_not_depend_on_the_plan(team):
    client = _session(team["owner"], team["organization"])
    assert client.get(PATIENTS).status_code == 402
    assert client.get("/api/v1/auth/mfa/").status_code == 200
    _setup_totp(client)


# --- Duas clínicas, políticas diferentes -------------------------------------------


@pytest.fixture
def two_clinics(team):
    therapist = _member(team["organization"], Role.THERAPIST)
    free = make_organization(make_user("dono.livre@example.test"), "clinica-livre")
    add_member(free, therapist, Role.THERAPIST)
    _require_mfa(team["organization"])
    return {"user": therapist, "strict": team["organization"], "free": free}


def test_each_clinic_follows_its_own_policy(two_clinics):
    user, strict, free = two_clinics["user"], two_clinics["strict"], two_clinics["free"]
    assert _session(user, free).get(PATIENTS).status_code == 200
    assert _session(user, free).get(_url(free, "")).status_code == 200
    assert _code(_session(user, strict).get(PATIENTS)) == "MFA_SETUP_REQUIRED"
    # Pelo endereço, com a outra clínica ativa.
    assert _code(_session(user, free).get(_url(strict, ""))) == "MFA_SETUP_REQUIRED"
    assert _session(user, strict).get(_url(free, "")).status_code == 200
    # Sem cabeçalho vale a clínica padrão, que aqui é a exigente.
    assert _code(_session(user).get(PATIENTS)) == "MFA_SETUP_REQUIRED"


def test_switching_clinics_stays_open_both_ways(two_clinics):
    client = _session(two_clinics["user"], two_clinics["strict"])
    left = client.post(_url(two_clinics["free"], "activate/"))
    assert left.status_code == 200
    assert left.json()["membership"]["mfa_setup_required"] is False
    back = client.post(_url(two_clinics["strict"], "activate/"))
    assert back.status_code == 200
    assert back.json()["membership"]["mfa_setup_required"] is True


def test_records_of_the_strict_clinic_do_not_open_through_the_other(two_clinics):
    user, strict, free = two_clinics["user"], two_clinics["strict"], two_clinics["free"]
    patient = make_patient(strict, user)
    evolution = Evolution.objects.create(
        organization=strict, patient=patient, created_by=user, content="Texto fictício", session_date=timezone.localdate()
    )
    record = f"/api/v1/records/patients/{patient.pk}/clinical-evolutions/"
    listing = "/api/v1/records/evolutions/"
    client = _session(user, free)
    assert client.get(record).status_code == 403
    assert client.get(listing).json()["pagination"]["count"] == 0
    changed = client.patch(f"{listing}{evolution.pk}/", {"content": "Trocado"}, format="json")
    assert changed.status_code == 404

    _setup_totp(client)
    assert client.get(record).status_code == 200
    assert client.get(listing).json()["pagination"]["count"] == 1


@pytest.mark.parametrize("active", ["strict", "free"])
def test_no_read_route_shows_the_strict_clinic(clinic, active):  # noqa: F811 -- fixture importada
    """Percorre todas as rotas de leitura: nada da clínica exigente aparece antes do TOTP."""

    owner, strict = clinic["owner"], clinic["organization"]
    free = make_organization(make_user("dono.livre@example.test"), "clinica-livre")
    add_member(free, owner, Role.OWNER)
    _require_mfa(strict)
    client = _session(owner, strict if active == "strict" else free)
    assert leaks(client, clinic, *MARKS) == []
    if active == "strict":
        _enable_totp(owner)
        assert leaks(client, clinic, MARKS[0])


# --- Permissões e o que continua rodando --------------------------------------------


def test_clinical_roles_come_from_the_permission_matrix():
    assert CLINICAL_ROLES == {Role.OWNER, Role.ADMIN, Role.THERAPIST}
    for role, granted in ROLE_CAPABILITIES.items():
        assert bool(granted & CLINICAL_CAPABILITIES) is (role in CLINICAL_ROLES)


def test_pending_member_loses_only_clinical_capabilities(team):
    membership = OrganizationMembership.objects.get(user=team["owner"])
    before = set(effective_capabilities(membership))
    clinical = OrganizationMembership.objects.filter(capability_q("records.view"), user=team["owner"])
    assert clinical.exists()  # clínica antiga, ainda sem linha de configurações

    _require_mfa(team["organization"])
    membership = OrganizationMembership.objects.get(user=team["owner"])
    assert before - set(effective_capabilities(membership)) == CLINICAL_CAPABILITIES
    assert not has_capability(membership, "records.view")
    assert has_capability(membership, "communications.manage")
    assert not clinical.all().exists()

    _enable_totp(team["owner"])
    assert has_capability(membership, "records.view")
    assert clinical.all().exists()


def test_automatic_messages_keep_running_for_who_has_not_set_up_yet(team):
    _require_mfa(team["organization"])
    message = create_communication(
        owner=team["owner"],
        created_by=None,
        organization=team["organization"],
        patient=make_patient(team["organization"], team["owner"]),
        channel=Communication.Channel.EMAIL,
        category=Communication.Category.PATIENT_MESSAGE,
        subject="Lembrete",
        body="Lembrete automático fictício.",
        idempotency_key="mfa-policy-automatic",
    )
    assert message.status == Communication.Status.QUEUED
