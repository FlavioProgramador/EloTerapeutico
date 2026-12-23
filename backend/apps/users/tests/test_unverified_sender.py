"""Sem e-mail confirmado, a pessoa usa o sistema mas não manda mensagem a terceiros."""

from __future__ import annotations

import importlib
from datetime import timedelta

import pytest
from django.apps import apps as django_apps
from django.contrib.auth.tokens import default_token_generator
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework.test import APIClient

from apps.communications.models import Communication, CommunicationAutomation, CommunicationTemplate
from apps.communications.services import create_communication
from apps.communications.services.automations import emit_domain_event
from apps.communications.tests.test_system_notifications import add_member, make_organization, make_patient, make_user
from apps.organizations.models import OrganizationInvitation, OrganizationMembership
from apps.organizations.services.invitations import create_invitation
from apps.scheduling.models import Appointment
from apps.users.models import SocialAccount, User
from apps.users.services import email_verification
from apps.users.services.email_verification import EmailNotVerifiedError
from apps.users.services.sessions import issue_token_pair
from apps.users.services.social_auth import OAuthIdentity, link_with_password, resolve_identity

pytestmark = pytest.mark.django_db

Role = OrganizationMembership.Role
COMMUNICATIONS = "/api/v1/communications/"


def _unverified(email: str, name: str = "Pessoa Sem Confirmar") -> User:
    user = make_user(email, name)
    User.objects.filter(pk=user.pk).update(email_verified_at=None)
    user.refresh_from_db()
    return user


@pytest.fixture
def scene():
    owner = _unverified("sem.confirmar@example.test")
    organization = make_organization(owner, "clinica-sem-confirmar")
    OrganizationMembership.objects.filter(organization=organization).update(role=Role.OWNER)
    client = APIClient()
    client.credentials(
        HTTP_AUTHORIZATION=f"Bearer {issue_token_pair(user=owner)['access']}",
        HTTP_X_ORGANIZATION_ID=str(organization.pk),
    )
    return {
        "owner": owner,
        "organization": organization,
        "client": client,
        "patient": make_patient(organization, owner),
        "invitations": f"/api/v1/organizations/{organization.pk}/invitations/",
    }


def _assert_blocked(response) -> None:
    assert response.status_code == 403, response.content
    error = response.json()["error"]
    assert error["code"] == "EMAIL_NOT_VERIFIED"
    assert "Confirme seu e-mail" in error["message"] and "Reenviar link" in error["message"]


def _message(scene, **overrides):
    data = {
        "owner": scene["owner"],
        "created_by": scene["owner"],
        "organization": scene["organization"],
        "patient": scene["patient"],
        "channel": Communication.Channel.EMAIL,
        "category": Communication.Category.PATIENT_MESSAGE,
        "subject": "Aviso fictício",
        "body": "Mensagem fictícia.",
        "idempotency_key": f"sem-confirmar-{Communication.objects.count()}",
    }
    return create_communication(**{**data, **overrides})


# --- Convites -----------------------------------------------------------------------


def test_team_invitations_wait_for_the_confirmation(scene, django_capture_on_commit_callbacks):
    payload = {"email": "convidada.nova@example.test", "role": Role.RECEPTIONIST}
    with django_capture_on_commit_callbacks(execute=True):
        _assert_blocked(scene["client"].post(scene["invitations"], payload, format="json"))
    assert not OrganizationInvitation.objects.exists()
    assert not Communication.objects.exists()

    email_verification.mark_verified(scene["owner"])
    assert scene["client"].post(scene["invitations"], payload, format="json").status_code == 201


def test_pending_invitation_can_be_revoked_but_not_resent(scene):
    colleague = make_user("colega.confirmada@example.test")
    email_verification.mark_verified(colleague)
    add_member(scene["organization"], colleague, Role.ADMIN)
    invitation, _ = create_invitation(
        actor=colleague, organization=scene["organization"], email="pendente@example.test", role=Role.VIEWER
    )
    token_hash = invitation.token_hash
    _assert_blocked(scene["client"].post(f"{scene['invitations']}{invitation.pk}/resend/"))
    invitation.refresh_from_db()
    assert invitation.token_hash == token_hash
    assert scene["client"].post(f"{scene['invitations']}{invitation.pk}/revoke/").status_code == 200


def test_adding_a_registered_person_directly_is_not_a_shortcut(scene):
    make_user("ja.cadastrada@example.test")
    members = f"/api/v1/organizations/{scene['organization'].pk}/members/"
    _assert_blocked(
        scene["client"].post(members, {"email": "ja.cadastrada@example.test", "role": Role.VIEWER}, format="json")
    )
    assert OrganizationMembership.objects.filter(organization=scene["organization"]).count() == 1


# --- Mensagens a pacientes ----------------------------------------------------------


def test_person_can_prepare_but_not_send_messages(scene):
    client, patient = scene["client"], scene["patient"]
    payload = {
        "channel": "email",
        "category": "patient_message",
        "patient_id": patient.pk,
        "subject": "Aviso",
        "body": "Mensagem fictícia.",
    }
    _assert_blocked(client.post(COMMUNICATIONS, payload, format="json"))
    assert not Communication.objects.exists()

    draft = client.post(COMMUNICATIONS, {**payload, "draft": True}, format="json")
    assert draft.status_code == 201, draft.content
    url = f"{COMMUNICATIONS}{draft.json()['public_id']}/"
    _assert_blocked(client.post(f"{url}send/"))
    later = (timezone.now() + timedelta(days=1)).isoformat()
    _assert_blocked(client.post(f"{url}schedule/", {"scheduled_at": later}, format="json"))
    assert Communication.objects.get().status == Communication.Status.DRAFT

    Communication.objects.update(status=Communication.Status.FAILED)
    _assert_blocked(client.post(f"{url}retry/"))
    assert Communication.objects.get().status == Communication.Status.FAILED

    Communication.objects.update(status=Communication.Status.DRAFT)
    email_verification.mark_verified(scene["owner"])
    assert client.post(f"{url}send/").status_code == 200


def test_manual_whatsapp_link_is_not_a_way_around(scene):
    """A automação deixa a mensagem pronta; quem abre o link é que envia."""

    link = "https://wa.me/5521999999999?text=ficticio"
    message = _message(scene, channel=Communication.Channel.WHATSAPP_MANUAL, automated=True)
    Communication.objects.filter(pk=message.pk).update(
        status=Communication.Status.DRAFT, metadata={"manual_url": link, "requires_confirmation": True}
    )
    url = f"{COMMUNICATIONS}{message.public_id}/"
    detail = scene["client"].get(url)
    assert detail.status_code == 200
    assert detail.json()["metadata"] == {"requires_confirmation": True, "manual_ready": True}
    assert "wa.me" not in detail.content.decode()
    _assert_blocked(scene["client"].post(f"{url}open-manual/"))
    message.refresh_from_db()
    assert "manual_opened_at" not in message.metadata

    email_verification.mark_verified(scene["owner"])
    assert scene["client"].post(f"{url}open-manual/").json() == {"url": link}


def test_links_sent_from_other_screens_explain_the_reason(scene):
    base = f"/api/v1/patients/{scene['patient'].pk}/"
    created = scene["client"].post(f"{base}registration-link/", {}, format="json")
    assert created.status_code == 201, created.content
    token = created.json()["path"].split("#token=")[1]
    refused = scene["client"].post(f"{base}registration-link-email/", {"token": token}, format="json")
    assert refused.status_code == 409
    assert "Confirme seu e-mail" in refused.json()["detail"]
    assert not Communication.objects.exists()


# --- O que não pode parar -----------------------------------------------------------


def test_reading_and_clinical_work_stay_open(scene):
    client, patient = scene["client"], scene["patient"]
    for path in (
        "/api/v1/patients/",
        COMMUNICATIONS,
        scene["invitations"],
        f"/api/v1/records/patients/{patient.pk}/clinical-evolutions/",
        "/api/v1/scheduling/appointments/",
    ):
        assert client.get(path).status_code == 200, path
    evolution = client.post(
        "/api/v1/records/evolutions/",
        {"patient": patient.pk, "session_date": str(timezone.localdate()), "content": "Evolução fictícia."},
        format="json",
    )
    assert evolution.status_code == 201, evolution.content


def _appointment(scene) -> Appointment:
    start = timezone.now() + timedelta(days=3)
    return Appointment.objects.create(
        organization=scene["organization"],
        patient=scene["patient"],
        therapist=scene["owner"],
        start_time=start,
        end_time=start + timedelta(minutes=50),
        session_value=100,
    )


def test_automations_created_by_the_person_keep_sending(scene):
    template = CommunicationTemplate.objects.create(
        organization=scene["organization"],
        owner=scene["owner"],
        name="Aviso fictício",
        slug="aviso-ficticio",
        channel=Communication.Channel.EMAIL,
        category=Communication.Category.PATIENT_MESSAGE,
        subject_template="Aviso",
        body_template="Mensagem automática fictícia.",
    )
    CommunicationAutomation.objects.create(
        organization=scene["organization"],
        owner=scene["owner"],
        created_by=scene["owner"],
        name="Aviso fictício",
        event_type="teste.confirmacao",
        channel=Communication.Channel.EMAIL,
        template=template,
        is_active=True,
    )
    created = emit_domain_event(
        owner=scene["owner"],
        event_type="teste.confirmacao",
        organization=scene["organization"],
        patient=scene["patient"],
        source_object_type="patients.Patient",
        source_object_id=str(scene["patient"].pk),
        event_version="1",
    )
    assert [item.status for item in created] == [Communication.Status.QUEUED]


def test_answer_to_a_booking_request_reaches_the_patient(scene):
    message = _message(scene, source_event="agenda.online_booking_confirmed")
    assert message.status == Communication.Status.QUEUED


def test_online_session_update_goes_out_only_after_a_first_invitation(scene):
    appointment = _appointment(scene)
    invitation = {"appointment": appointment, "source_event": "telemedicine.invitation.created"}
    with pytest.raises(EmailNotVerifiedError):
        _message(scene, **invitation)

    colleague = make_user("colega.online@example.test")
    email_verification.mark_verified(colleague)
    first = _message(scene, **invitation, created_by=colleague)
    # Só conta o convite que o paciente recebeu: a remarcação cancela o que estava na fila.
    for status in ("queued", "scheduled", "processing", "failed", "canceled"):
        Communication.objects.filter(pk=first.pk).update(status=status)
        for event in ("telemedicine.invitation.created", "telemedicine.appointment.canceled"):
            with pytest.raises(EmailNotVerifiedError):
                _message(scene, appointment=appointment, source_event=event)

    Communication.objects.filter(pk=first.pk).update(status="sent", sent_at=timezone.now())
    # Remarcada por quem não confirmou: o paciente ainda precisa do horário novo.
    assert _message(scene, **invitation).status == Communication.Status.QUEUED
    assert _message(scene, appointment=appointment, source_event="telemedicine.appointment.canceled").pk
    # O convite de um atendimento não libera mensagens avulsas sobre ele.
    with pytest.raises(EmailNotVerifiedError):
        _message(scene, appointment=appointment, source_event="manual")


# --- Saídas para quem está sem confirmar ----------------------------------------------


def test_accounts_from_before_the_feature_count_as_confirmed():
    """A migration 0008 já confirmou quem existia; o bloqueio não alcança essas contas."""

    old = _unverified("conta.antiga@example.test")
    migration = importlib.import_module("apps.users.migrations.0008_email_verification")
    migration.mark_existing_accounts_as_verified(django_apps, None)
    old.refresh_from_db()
    assert old.email_verified_at == old.date_joined
    email_verification.require_verified_email(old)


def test_resending_the_link_works_even_without_a_plan(scene, settings, mailoutbox):
    settings.BILLING_REQUIRE_SUBSCRIPTION = True
    assert scene["client"].get("/api/v1/patients/").status_code == 402
    assert scene["client"].post("/api/v1/auth/email/resend/").json() == {"sent": True}
    assert len(mailoutbox) == 1
    token = mailoutbox[0].body.split("/confirmar-email?token=")[1].split()[0]
    assert APIClient().post("/api/v1/auth/email/confirm/", {"token": token}, format="json").status_code == 200
    scene["owner"].refresh_from_db()
    email_verification.require_verified_email(scene["owner"])


def test_accepting_an_invitation_confirms_the_email(scene):
    email_verification.mark_verified(scene["owner"])
    _, raw = create_invitation(
        actor=scene["owner"], organization=scene["organization"], email="aceita@example.test", role=Role.ADMIN
    )
    guest = _unverified("aceita@example.test")
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {issue_token_pair(user=guest)['access']}")
    accepted = client.post("/api/v1/organizations/invitations/accept/", {"token": raw}, format="json")
    assert accepted.status_code == 200, accepted.content
    guest.refresh_from_db()
    assert guest.email_verified_at is not None


def test_password_reset_link_confirms_the_email(scene):
    owner = scene["owner"]
    new_password = "".join(["Outra", "Senha", "2026!"])
    response = APIClient().post(
        "/api/v1/auth/password/reset/confirm/",
        {
            "uidb64": urlsafe_base64_encode(force_bytes(owner.pk)),
            "token": default_token_generator.make_token(owner),
            "new_password": new_password,
            "new_password_confirm": new_password,
        },
        format="json",
    )
    assert response.status_code == 200, response.content
    owner.refresh_from_db()
    assert owner.email_verified_at is not None


@pytest.mark.parametrize(
    ("email", "verified", "confirms"),
    [
        ("Sem.Confirmar@example.test", True, True),
        ("sem.confirmar@example.test", False, False),
        ("outro.endereco@example.test", True, False),
    ],
)
def test_social_login_confirms_only_the_same_verified_address(scene, email, verified, confirms):
    SocialAccount.objects.create(user=scene["owner"], provider="google", subject="sub-confirma", email=email)
    identity = OAuthIdentity(
        provider="google", subject="sub-confirma", email=email, email_verified=verified, full_name="Pessoa"
    )
    assert resolve_identity(identity, request=None)["status"] == "authenticated"
    scene["owner"].refresh_from_db()
    assert (scene["owner"].email_verified_at is not None) is confirms


def test_connecting_a_provider_confirms_the_email(scene):
    identity = OAuthIdentity(
        provider="google", subject="sub-novo", email=scene["owner"].email, email_verified=True, full_name="Pessoa"
    )
    pending = resolve_identity(identity, request=None)
    assert pending["status"] == "link_required"
    link_with_password(pending["pending"], "SenhaForte123!", request=None)
    scene["owner"].refresh_from_db()
    assert scene["owner"].email_verified_at is not None
