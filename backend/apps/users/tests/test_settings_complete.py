"""Configurações: perfil, consultório, logo, recebimentos, sessões e equipe."""

from __future__ import annotations

import io
from decimal import Decimal

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.organizations.models import Organization, OrganizationInvitation, OrganizationMembership, ProfessionalProfile
from apps.users.models import AuthSession, PracticeSettings, User
from apps.users.services.settings import get_payment_summary, get_practice_branding

pytestmark = pytest.mark.django_db

VALID_CPF = "529.982.247-25"
VALID_CNPJ = "11.222.333/0001-81"


def make_user(email: str, role: str = User.Role.THERAPIST) -> User:
    return User.objects.create_user(
        email=email,
        password="SenhaForte123!",
        full_name="Profissional Fictício",
        role=role,
        email_verified_at=timezone.now(),
    )


def client_for(user: User, organization: Organization | None = None) -> APIClient:
    client = APIClient()
    if organization is not None:
        client.credentials(HTTP_X_ORGANIZATION_ID=str(organization.pk))
    client.force_authenticate(user)
    return client


def make_org(owner: User, name: str = "Consultório Fictício") -> tuple[Organization, OrganizationMembership]:
    organization = Organization.objects.create(name=name, slug=f"org-{owner.pk}-{name[:6].lower()}", created_by=owner)
    membership = OrganizationMembership.objects.create(
        organization=organization,
        user=owner,
        role=OrganizationMembership.Role.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
    )
    return organization, membership


def add_member(organization: Organization, user: User, role: str) -> OrganizationMembership:
    return OrganizationMembership.objects.create(
        organization=organization,
        user=user,
        role=role,
        status=OrganizationMembership.Status.ACTIVE,
    )


def image_file(name: str = "foto.png", fmt: str = "PNG", size=(64, 64)) -> SimpleUploadedFile:
    buffer = io.BytesIO()
    Image.new("RGB", size, (200, 120, 80)).save(buffer, format=fmt)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type=f"image/{fmt.lower()}")


@pytest.fixture(autouse=True)
def _media_root(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


# ── Perfil ──────────────────────────────────────────────────────────────────


def test_profile_patch_returns_full_profile_and_new_fields():
    user = make_user("perfil@example.test")
    response = client_for(user).patch(
        reverse("user-me"),
        {
            "full_name": "Ana Fictícia",
            "council_type": "crp",
            "crp_number": "06/123456",
            "therapeutic_approach": "Terapia cognitivo-comportamental",
        },
        format="json",
    )

    assert response.status_code == 200, response.data
    body = response.json()
    assert body["email"] == "perfil@example.test"
    assert body["id"] == user.pk
    assert body["council_type"] == "CRP"
    assert body["therapeutic_approach"] == "Terapia cognitivo-comportamental"
    assert "capabilities" in body
    assert "avatar" not in body


def test_profile_accepts_other_councils_and_rejects_garbage():
    user = make_user("conselho@example.test")
    client = client_for(user)

    ok = client.patch(reverse("user-me"), {"council_type": "CRM", "crp_number": "SP-123456"}, format="json")
    bad = client.patch(reverse("user-me"), {"crp_number": "<script>"}, format="json")

    assert ok.status_code == 200
    assert bad.status_code == 400


@pytest.mark.parametrize(
    "payload",
    [
        {"default_session_value": "-10.00"},
        {"timezone": "Mars/Base"},
        {"full_name": "  "},
        {"professional_address": {"zip_code": "123"}},
        {"professional_address": {"state": "XX"}},
        {"professional_address": {"unknown": "x"}},
    ],
)
def test_profile_rejects_invalid_values(payload):
    user = make_user(f"invalido-{abs(hash(str(payload)))}@example.test")
    response = client_for(user).patch(reverse("user-me"), payload, format="json")
    assert response.status_code == 400


def test_profile_sync_updates_professional_profile_of_active_membership():
    user = make_user("sync@example.test")
    organization, membership = make_org(user)
    ProfessionalProfile.objects.create(membership=membership, display_name="Antigo")

    response = client_for(user, organization).patch(
        reverse("user-me"),
        {"display_name": "Dra. Fictícia", "council_type": "CRP", "crp_number": "06/999999", "specialty": "Infantil"},
        format="json",
    )

    assert response.status_code == 200
    profile = ProfessionalProfile.objects.get(membership=membership)
    assert profile.display_name == "Dra. Fictícia"
    assert profile.council_number == "06/999999"
    assert profile.specialties == ["Infantil"]


def test_receptionist_cannot_change_session_value():
    owner = make_user("dono-valor@example.test")
    organization, _ = make_org(owner)
    receptionist = make_user("recepcao-valor@example.test", role=User.Role.SECRETARY)
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST)

    response = client_for(receptionist, organization).patch(
        reverse("user-me"), {"default_session_value": "200.00"}, format="json"
    )

    assert response.status_code == 403
    receptionist.refresh_from_db()
    assert receptionist.default_session_value == Decimal("0")


def test_therapist_can_change_session_value_and_capabilities_reflect_role():
    user = make_user("valor@example.test")
    client = client_for(user)

    response = client.patch(reverse("user-me"), {"default_session_value": "180.50"}, format="json")

    assert response.status_code == 200
    assert response.json()["default_session_value"] == "180.50"
    assert response.json()["capabilities"]["manage_finances"] is True


# ── Foto e logo ─────────────────────────────────────────────────────────────


def test_avatar_upload_serve_and_remove_only_for_owner():
    user = make_user("foto@example.test")
    other = make_user("outra-foto@example.test")
    client = client_for(user)

    upload = client.post(reverse("user-me-avatar"), {"file": image_file()}, format="multipart")
    assert upload.status_code == 200, upload.data
    assert upload.json()["has_avatar"] is True

    served = client.get(reverse("user-me-avatar"))
    assert served.status_code == 200
    assert served["Content-Type"] == "image/png"
    served.getvalue()  # ler até o fim libera o arquivo

    # Outro usuário não enxerga a foto alheia: recebe a própria (inexistente).
    assert client_for(other).get(reverse("user-me-avatar")).status_code == 404

    removed = client.delete(reverse("user-me-avatar"))
    assert removed.status_code == 204
    user.refresh_from_db()
    assert not user.avatar


def test_avatar_rejects_non_image_and_large_files():
    user = make_user("foto-ruim@example.test")
    client = client_for(user)

    fake = SimpleUploadedFile("foto.png", b"isto nao e uma imagem", content_type="image/png")
    assert client.post(reverse("user-me-avatar"), {"file": fake}, format="multipart").status_code == 400

    big = SimpleUploadedFile("grande.png", b"0" * (2 * 1024 * 1024 + 1), content_type="image/png")
    assert client.post(reverse("user-me-avatar"), {"file": big}, format="multipart").status_code == 400

    gif = image_file("anim.gif", "GIF")
    assert client.post(reverse("user-me-avatar"), {"file": gif}, format="multipart").status_code == 400


def test_logo_upload_feeds_branding_helper():
    user = make_user("logo@example.test")
    client = client_for(user)

    response = client.post(reverse("user-settings-logo"), {"file": image_file("logo.png")}, format="multipart")

    assert response.status_code == 200, response.data
    assert response.json()["has_logo"] is True
    branding = get_practice_branding(user)
    assert branding["logo_data_uri"].startswith("data:image/png;base64,")


# ── Consultório ─────────────────────────────────────────────────────────────


def test_practice_validates_document_timezone_and_address():
    user = make_user("consultorio@example.test")
    client = client_for(user)

    assert client.patch(reverse("user-settings"), {"document": "123"}, format="json").status_code == 400
    assert client.patch(reverse("user-settings"), {"document": "111.111.111-11"}, format="json").status_code == 400
    assert client.patch(reverse("user-settings"), {"timezone": "xx"}, format="json").status_code == 400

    response = client.patch(
        reverse("user-settings"),
        {
            "clinic_name": "Espaço Fictício",
            "document": "11222333000181",
            "address": {
                "zip_code": "01310100",
                "street": "Av. Exemplo",
                "number": "100",
                "city": "São Paulo",
                "state": "sp",
            },
            "timezone": "America/Manaus",
        },
        format="json",
    )

    assert response.status_code == 200, response.data
    body = response.json()
    assert body["document"] == VALID_CNPJ
    assert body["address"]["zip_code"] == "01310-100"
    assert body["address"]["state"] == "SP"
    assert body["clinic_name"] == "Espaço Fictício"
    user.refresh_from_db()
    assert user.clinic_name == "Espaço Fictício"


def test_practice_save_mirrors_active_organization_for_owner():
    owner = make_user("espelho@example.test")
    organization, _ = make_org(owner, "Nome Antigo")

    response = client_for(owner, organization).patch(
        reverse("user-settings"),
        {"clinic_name": "Nome Novo", "document": VALID_CPF, "timezone": "America/Recife"},
        format="json",
    )

    assert response.status_code == 200
    organization.refresh_from_db()
    assert organization.name == "Nome Novo"
    assert organization.document == VALID_CPF
    assert organization.timezone == "America/Recife"


def test_practice_save_does_not_touch_organization_for_therapist_member():
    owner = make_user("dono-espelho@example.test")
    organization, _ = make_org(owner, "Clínica Fictícia")
    therapist = make_user("terapeuta-espelho@example.test")
    add_member(organization, therapist, OrganizationMembership.Role.THERAPIST)

    response = client_for(therapist, organization).patch(
        reverse("user-settings"), {"clinic_name": "Meu Nome"}, format="json"
    )

    assert response.status_code == 200
    organization.refresh_from_db()
    assert organization.name == "Clínica Fictícia"


def test_policies_save_and_fee_percent_is_bounded():
    user = make_user("politicas@example.test")
    client = client_for(user)

    bad = client.patch(reverse("user-settings"), {"no_show_fee_percent": 150}, format="json")
    ok = client.patch(
        reverse("user-settings"),
        {
            "cancellation_policy": "Cancelamentos com 24 horas de antecedência.",
            "no_show_policy": "Faltas sem aviso são cobradas.",
            "charge_no_show": True,
            "no_show_fee_percent": 50,
            "cancellation_notice_hours": 24,
        },
        format="json",
    )

    assert bad.status_code == 400
    assert ok.status_code == 200, ok.data
    settings_obj = PracticeSettings.objects.get(user=user)
    assert settings_obj.charge_no_show is True
    assert settings_obj.no_show_fee_percent == 50


def test_receptionist_cannot_change_fee_policies():
    owner = make_user("dono-multa@example.test")
    organization, _ = make_org(owner)
    receptionist = make_user("recepcao-multa@example.test", role=User.Role.SECRETARY)
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST)

    response = client_for(receptionist, organization).patch(
        reverse("user-settings"), {"charge_no_show": True}, format="json"
    )

    assert response.status_code == 403


# ── Recebimentos ────────────────────────────────────────────────────────────


def test_payment_details_are_encrypted_and_normalized():
    user = make_user("pix@example.test")
    client = client_for(user)

    response = client.patch(
        reverse("user-settings-payment"),
        {
            "pix_key_type": "phone",
            "pix_key": "(11) 91234-5678",
            "bank_code": "001",
            "bank_name": "Banco Fictício",
            "bank_agency": "1234-5",
            "bank_account": "12345-6",
            "bank_account_type": "checking",
            "account_holder_name": "Ana Fictícia",
            "account_holder_document": "52998224725",
        },
        format="json",
    )

    assert response.status_code == 200, response.data
    assert response["Cache-Control"] == "no-store"
    body = response.json()
    assert body["pix_key"] == "+5511912345678"
    assert body["account_holder_document"] == VALID_CPF
    from django.db import connection

    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT pix_key, bank_account FROM users_practicesettings WHERE user_id = %s",
            [user.pk],
        )
        raw = cursor.fetchone()
    assert all(value.startswith(("v1:", "v2:")) for value in raw)
    assert "12345-6" not in raw[1]
    assert "+5511912345678" in get_payment_summary(user)


@pytest.mark.parametrize(
    "payload",
    [
        {"pix_key": "52998224725"},
        {"pix_key_type": "cpf", "pix_key": "12345678900"},
        {"pix_key_type": "email", "pix_key": "nao-e-email"},
        {"pix_key_type": "random", "pix_key": "abc"},
        {"bank_code": "1"},
        {"bank_account": "12345-6"},
        {"account_holder_document": "123"},
    ],
)
def test_payment_details_validation(payload):
    user = make_user(f"pix-ruim-{abs(hash(str(payload)))}@example.test")
    response = client_for(user).patch(reverse("user-settings-payment"), payload, format="json")
    assert response.status_code == 400


def test_receptionist_cannot_read_or_change_payment_details():
    owner = make_user("dono-pix@example.test")
    organization, _ = make_org(owner)
    receptionist = make_user("recepcao-pix@example.test", role=User.Role.SECRETARY)
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST)
    client = client_for(receptionist, organization)

    assert client.get(reverse("user-settings-payment")).status_code == 403
    response = client.patch(reverse("user-settings-payment"), {"pix_key_type": "random"}, format="json")
    assert response.status_code == 403


def test_payment_details_are_isolated_per_user():
    owner = make_user("isolado-a@example.test")
    other = make_user("isolado-b@example.test")
    client_for(other).patch(
        reverse("user-settings-payment"), {"pix_key_type": "email", "pix_key": "b@example.test"}, format="json"
    )

    response = client_for(owner).get(reverse("user-settings-payment"))

    assert response.status_code == 200
    assert response.json()["pix_key"] == ""


def test_payment_values_never_reach_audit_log():
    from apps.audit.models import AuditLog

    user = make_user("auditoria-pix@example.test")
    client_for(user).patch(
        reverse("user-settings-payment"), {"pix_key_type": "email", "pix_key": "segredo@example.test"}, format="json"
    )

    for entry in AuditLog.objects.all():
        assert "segredo@example.test" not in str(entry.__dict__)


# ── Sessões ─────────────────────────────────────────────────────────────────


def test_revoke_other_sessions_keeps_current(api_client):
    from apps.users.services.sessions import issue_token_pair

    user = make_user("sessoes@example.test")
    current = issue_token_pair(user=user)
    issue_token_pair(user=user)
    issue_token_pair(user=user)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {current['access']}")

    response = api_client.post(reverse("auth-session-revoke-others"))

    assert response.status_code == 200, response.data
    assert response.json()["revoked_sessions"] == 2
    assert AuthSession.objects.filter(user=user, revoked_at__isnull=True).count() == 1


# ── Equipe ──────────────────────────────────────────────────────────────────


def test_invite_existing_member_returns_400_not_500():
    owner = make_user("dono-convite@example.test")
    organization, _ = make_org(owner)
    member = make_user("membro-convite@example.test")
    add_member(organization, member, OrganizationMembership.Role.THERAPIST)
    client = client_for(owner, organization)
    url = reverse("organizations:invitations", args=[organization.pk])

    existing = client.post(url, {"email": "membro-convite@example.test", "role": "therapist"}, format="json")
    first = client.post(url, {"email": "nova@example.test", "role": "therapist"}, format="json")
    duplicate = client.post(url, {"email": "NOVA@example.test", "role": "receptionist"}, format="json")

    assert existing.status_code == 400
    assert first.status_code == 201
    assert duplicate.status_code == 400
    assert OrganizationInvitation.objects.filter(organization=organization).count() == 1


def test_admin_cannot_change_or_remove_owner_and_nobody_changes_self():
    owner = make_user("dono-equipe@example.test")
    organization, owner_membership = make_org(owner)
    second_owner = make_user("dono2-equipe@example.test")
    second_membership = add_member(organization, second_owner, OrganizationMembership.Role.OWNER)
    admin = make_user("admin-equipe@example.test")
    admin_membership = add_member(organization, admin, OrganizationMembership.Role.ADMIN)
    admin_client = client_for(admin, organization)
    detail = "organizations:member-detail"

    demote = admin_client.patch(
        reverse(detail, args=[organization.pk, second_membership.pk]), {"role": "viewer"}, format="json"
    )
    remove = admin_client.delete(reverse(detail, args=[organization.pk, owner_membership.pk]))
    self_change = admin_client.patch(
        reverse(detail, args=[organization.pk, admin_membership.pk]), {"role": "owner"}, format="json"
    )

    assert demote.status_code == 403
    assert remove.status_code == 403
    assert self_change.status_code == 400
    second_membership.refresh_from_db()
    assert second_membership.role == OrganizationMembership.Role.OWNER


def test_removed_member_leaves_team_list():
    owner = make_user("dono-lista@example.test")
    organization, _ = make_org(owner)
    member = make_user("sai-lista@example.test")
    membership = add_member(organization, member, OrganizationMembership.Role.VIEWER)
    client = client_for(owner, organization)

    assert (
        client.delete(reverse("organizations:member-detail", args=[organization.pk, membership.pk])).status_code == 204
    )
    listing = client.get(reverse("organizations:members", args=[organization.pk]))

    assert listing.status_code == 200
    assert member.email not in [item["user_email"] for item in listing.json()]


def test_receptionist_cannot_manage_team():
    owner = make_user("dono-recep-equipe@example.test")
    organization, _ = make_org(owner)
    receptionist = make_user("recep-equipe@example.test", role=User.Role.SECRETARY)
    add_member(organization, receptionist, OrganizationMembership.Role.RECEPTIONIST)
    client = client_for(receptionist, organization)

    assert client.get(reverse("organizations:members", args=[organization.pk])).status_code == 403
    response = client.post(
        reverse("organizations:invitations", args=[organization.pk]),
        {"email": "x@example.test", "role": "admin"},
        format="json",
    )
    assert response.status_code == 403


def test_invitation_email_belongs_to_the_inviting_organization(django_capture_on_commit_callbacks):
    from apps.communications.models import Communication

    owner = make_user("dono-email-convite@example.test")
    organization, _ = make_org(owner, "Clínica do Convite")
    client = client_for(owner, organization)

    with django_capture_on_commit_callbacks(execute=True):
        response = client.post(
            reverse("organizations:invitations", args=[organization.pk]),
            {"email": "convidada@example.test", "role": "therapist"},
            format="json",
        )

    assert response.status_code == 201, response.data
    communication = Communication.objects.get(source_object_type="organization_invitation")
    assert communication.organization_id == organization.pk
