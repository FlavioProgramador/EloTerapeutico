"""Link de cadastro do paciente: geração, leitura pública, envio e revisão.

Decisão de segurança: o que o paciente envia pelo link público NÃO altera o
cadastro na hora. Fica numa submissão criptografada, pendente de revisão, e só
vai para o paciente quando o terapeuta aplica. Assim um link repassado a
terceiros não sobrescreve dados conferidos, conflitos de CPF dentro da clínica
não são revelados ao público e o terapeuta vê o que mudou antes de aceitar.
"""

from __future__ import annotations

import hashlib
import json
import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.exceptions.public import PublicError

from ..models import Patient, PatientRegistrationInvite, PatientRegistrationSubmission

logger = logging.getLogger(__name__)

INVITE_VALIDITY = timedelta(days=7)
CONSENT_VERSION = "cadastro-paciente-2026-11"
CONSENT_TEXT = (
    "Autorizo {clinic} a tratar os dados pessoais informados neste formulário "
    "para fins de cadastro, agendamento, contato e emissão de documentos ligados "
    "ao meu atendimento, conforme a Lei Geral de Proteção de Dados (Lei nº "
    "13.709/2018). Sei que posso pedir acesso, correção ou exclusão desses dados "
    "ao consultório a qualquer momento. Quando o paciente for menor de idade, "
    "declaro ser o responsável legal por ele."
)
PUBLIC_PATH = "/cadastro-paciente"

# Campos simples do paciente que o formulário público pode propor.
PATIENT_FIELDS: tuple[tuple[str, str], ...] = (
    ("full_name", "Nome completo"),
    ("social_name", "Nome social"),
    ("birth_date", "Data de nascimento"),
    ("cpf", "CPF"),
    ("rg", "RG"),
    ("gender", "Gênero"),
    ("marital_status", "Estado civil"),
    ("profession", "Profissão"),
    ("email", "E-mail"),
    ("phone", "Telefone"),
    ("whatsapp", "WhatsApp"),
    ("guardian_name", "Responsável legal"),
    ("guardian_relationship", "Parentesco do responsável"),
    ("guardian_cpf", "CPF do responsável"),
    ("guardian_phone", "Telefone do responsável"),
    ("guardian_email", "E-mail do responsável"),
    ("emergency_contact_name", "Contato de emergência"),
    ("emergency_contact_relationship", "Relação do contato de emergência"),
    ("emergency_contact_phone", "Telefone de emergência"),
)
ADDRESS_FIELDS: tuple[tuple[str, str], ...] = (
    ("zip_code", "CEP"),
    ("street", "Rua"),
    ("number", "Número"),
    ("complement", "Complemento"),
    ("neighborhood", "Bairro"),
    ("city", "Cidade"),
    ("state", "UF"),
)


class RegistrationLinkUnavailable(Exception):
    """Token inexistente, expirado, revogado ou já usado."""

    def __init__(self, reason: str):
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class IssuedInvite:
    invite: PatientRegistrationInvite
    raw_token: str

    @property
    def path(self) -> str:
        return f"{PUBLIC_PATH}#token={self.raw_token}"

    @property
    def url(self) -> str:
        return f"{settings.FRONTEND_URL.rstrip('/')}{self.path}"


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode()).hexdigest()


def clinic_display_name(organization) -> str:
    settings_obj = getattr(organization, "settings", None)
    business_name = getattr(settings_obj, "business_name_on_documents", "") if settings_obj else ""
    return (business_name or organization.name or "Consultório").strip()


def patient_first_name(patient: Patient) -> str:
    name = (patient.social_name or patient.full_name or "").strip()
    return name.split()[0] if name else ""


@transaction.atomic
def issue_registration_invite(*, patient: Patient, actor) -> IssuedInvite:
    """Gera um link novo e invalida qualquer link ainda ativo do paciente."""

    now = timezone.now()
    PatientRegistrationInvite.objects.select_for_update().filter(
        patient=patient,
        used_at__isnull=True,
        revoked_at__isnull=True,
    ).update(revoked_at=now)
    raw_token = secrets.token_urlsafe(32)
    invite = PatientRegistrationInvite.objects.create(
        organization_id=patient.organization_id,
        patient=patient,
        token_hash=hash_token(raw_token),
        expires_at=now + INVITE_VALIDITY,
        created_by=actor,
    )
    return IssuedInvite(invite=invite, raw_token=raw_token)


def _resolve_invite(raw_token: str, *, lock: bool = False) -> PatientRegistrationInvite:
    if not raw_token or len(raw_token) > 128:
        raise RegistrationLinkUnavailable("invalid")
    queryset = PatientRegistrationInvite.objects.select_related("patient", "organization", "organization__settings")
    if lock:
        queryset = queryset.select_for_update(of=("self",))
    invite = queryset.filter(token_hash=hash_token(raw_token)).first()
    if invite is None or invite.organization_id is None:
        raise RegistrationLinkUnavailable("invalid")
    if invite.organization_id != invite.patient.organization_id or invite.patient.deleted_at:
        raise RegistrationLinkUnavailable("invalid")
    if invite.used_at is not None:
        raise RegistrationLinkUnavailable("used")
    if invite.revoked_at is not None or invite.expires_at <= timezone.now():
        raise RegistrationLinkUnavailable("expired")
    return invite


def public_context(raw_token: str) -> dict[str, Any]:
    """O mínimo para a página pública: consultório, primeiro nome e validade."""

    invite = _resolve_invite(raw_token)
    clinic = clinic_display_name(invite.organization)
    return {
        "clinic_name": clinic,
        "patient_first_name": patient_first_name(invite.patient),
        "expires_at": invite.expires_at,
        "consent_version": CONSENT_VERSION,
        "consent_text": CONSENT_TEXT.format(clinic=clinic),
    }


def submit_registration(*, raw_token: str, data: dict[str, Any], client_ip: str | None) -> None:
    """Guarda o cadastro enviado (criptografado) e consome o link."""

    with transaction.atomic():
        invite = _resolve_invite(raw_token, lock=True)
        now = timezone.now()
        submission = PatientRegistrationSubmission.objects.create(
            organization_id=invite.patient.organization_id,
            patient=invite.patient,
            invite=invite,
            payload=json.dumps(data, ensure_ascii=False, default=str),
            consent_version=CONSENT_VERSION,
            consent_accepted_at=now,
            consent_ip=client_ip or None,
        )
        invite.used_at = now
        invite.save(update_fields=["used_at"])
        patient = invite.patient
        organization_id = invite.organization_id
        submission_id = submission.pk
        transaction.on_commit(lambda: _notify_therapist(patient, organization_id, submission_id))


def _notify_therapist(patient: Patient, organization_id, submission_id: int) -> None:
    """Notificação interna pelo serviço existente; falha aqui não perde o cadastro."""

    try:
        from apps.communications.services.notifications import create_notification

        create_notification(
            owner=patient.therapist,
            recipient=patient.therapist,
            organization=patient.organization,
            title="Cadastro preenchido pelo paciente",
            message=("Um paciente completou o cadastro pelo link enviado. Revise as informações antes de aplicá-las."),
            event_type="patients.registration_submitted",
            category="patients",
            internal_url=f"/dashboard/patients/{patient.pk}?cadastro=revisar",
            action_label="Revisar cadastro",
            deduplication_key=f"patient-registration:{submission_id}",
        )
    except Exception:  # noqa: BLE001 - notificação é acessória
        logger.warning("patient_registration_notification_failed", extra={"submission_id": submission_id})


def _latest_invite(patient: Patient) -> PatientRegistrationInvite | None:
    return (
        PatientRegistrationInvite.objects.filter(patient=patient, organization_id=patient.organization_id)
        .select_related("submission")
        .order_by("-created_at")
        .first()
    )


def registration_status(patient: Patient) -> dict[str, Any]:
    """Situação do cadastro para a ficha do paciente (sem token nem dados)."""

    invite = _latest_invite(patient)
    pending = (
        PatientRegistrationSubmission.objects.filter(
            patient=patient,
            organization_id=patient.organization_id,
            status=PatientRegistrationSubmission.Status.PENDING,
        )
        .order_by("-submitted_at")
        .first()
    )
    submission = getattr(invite, "submission", None) if invite else None
    if pending is not None:
        state = "submitted"
        submission = pending
    elif invite is None:
        state = "none"
    elif submission is not None:
        state = submission.status  # applied | discarded
    elif invite.is_valid:
        state = "sent"
    else:
        state = "expired"
    return {
        "status": state,
        "invite": (
            {
                "created_at": invite.created_at,
                "expires_at": invite.expires_at,
                "used_at": invite.used_at,
                "active": invite.is_valid,
            }
            if invite
            else None
        ),
        "submission": (
            {
                "id": submission.pk,
                "status": submission.status,
                "submitted_at": submission.submitted_at,
                "reviewed_at": submission.reviewed_at,
            }
            if submission
            else None
        ),
    }


def active_invite_for_token(*, patient: Patient, raw_token: str) -> PatientRegistrationInvite:
    invite = PatientRegistrationInvite.objects.filter(
        patient=patient,
        organization_id=patient.organization_id,
        token_hash=hash_token(raw_token or ""),
    ).first()
    if invite is None or not invite.is_valid:
        raise RegistrationLinkUnavailable("expired")
    return invite


def send_invite_by_email(*, patient: Patient, invite: PatientRegistrationInvite, raw_token: str, actor):
    """Envia o link pelo módulo de Comunicações (canal de e-mail da clínica)."""

    from apps.communications.models import Communication
    from apps.communications.services import create_communication

    if not patient.email:
        raise ValidationError("O paciente não tem e-mail cadastrado.")
    issued = IssuedInvite(invite=invite, raw_token=raw_token)
    clinic = clinic_display_name(patient.organization)
    expires = timezone.localtime(invite.expires_at).strftime("%d/%m/%Y")
    body = (
        f"Olá, {patient_first_name(patient)}!\n\n"
        f"{clinic} pediu que você complete seu cadastro. Leva poucos minutos e "
        f"é feito com segurança neste link pessoal:\n\n{issued.url}\n\n"
        f"O link vale até {expires} e pode ser usado uma única vez. "
        "Se você não reconhece este pedido, ignore esta mensagem."
    )
    return create_communication(
        owner=patient.therapist,
        created_by=actor,
        organization=patient.organization,
        patient=patient,
        channel=Communication.Channel.EMAIL,
        category=Communication.Category.PATIENT_MESSAGE,
        subject="Complete seu cadastro",
        body=body,
        idempotency_key=f"patient-registration-invite:{invite.pk}:email",
        source_event="patient.registration.invite",
        source_object_type="PatientRegistrationInvite",
        source_object_id=str(invite.pk),
    )


def pending_submission(patient: Patient) -> PatientRegistrationSubmission | None:
    return (
        PatientRegistrationSubmission.objects.filter(
            patient=patient,
            organization_id=patient.organization_id,
            status=PatientRegistrationSubmission.Status.PENDING,
        )
        .order_by("-submitted_at")
        .first()
    )


def _load_payload(submission: PatientRegistrationSubmission) -> dict[str, Any]:
    try:
        data = json.loads(submission.payload or "{}")
    except (TypeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _display(value: Any, field: str) -> str:
    if value in (None, ""):
        return ""
    if field == "gender":
        return str(Patient.Gender(value).label) if value in Patient.Gender.values else str(value)
    if field == "marital_status":
        return str(Patient.MaritalStatus(value).label) if value in Patient.MaritalStatus.values else str(value)
    text = str(value)
    digits = "".join(ch for ch in text if ch.isdigit())
    if field == "birth_date" and len(text) >= 10 and text[4] == "-":
        return f"{text[8:10]}/{text[5:7]}/{text[0:4]}"
    if field.endswith("cpf") and len(digits) == 11:
        return f"{digits[:3]}.{digits[3:6]}.{digits[6:9]}-{digits[9:]}"
    if (field.endswith("phone") or field == "whatsapp") and len(digits) in (10, 11):
        return f"({digits[:2]}) {digits[2:-4]}-{digits[-4:]}"
    if field == "zip_code" and len(digits) == 8:
        return f"{digits[:5]}-{digits[5:]}"
    return text


def submission_review(patient: Patient, submission: PatientRegistrationSubmission) -> dict[str, Any]:
    """Comparação campo a campo: valor atual x valor enviado pelo paciente."""

    data = _load_payload(submission)
    fields = []
    for key, label in PATIENT_FIELDS:
        submitted = data.get(key)
        if submitted in (None, ""):
            continue
        current = getattr(patient, key, "")
        fields.append(
            {
                "key": key,
                "label": label,
                "current": _display(current, key),
                "submitted": _display(submitted, key),
                "changed": str(current or "") != str(submitted or ""),
            }
        )
    current_address = patient.address if isinstance(patient.address, dict) else {}
    submitted_address = data.get("address") or {}
    for key, label in ADDRESS_FIELDS:
        submitted = submitted_address.get(key)
        if submitted in (None, ""):
            continue
        current = current_address.get(key, "")
        fields.append(
            {
                "key": f"address.{key}",
                "label": label,
                "current": _display(current, key),
                "submitted": _display(submitted, key),
                "changed": str(current or "") != str(submitted),
            }
        )
    return {
        "id": submission.pk,
        "submitted_at": submission.submitted_at,
        "consent_accepted_at": submission.consent_accepted_at,
        "consent_version": submission.consent_version,
        "fields": fields,
    }


class RegistrationApplyConflict(PublicError):
    pass


@transaction.atomic
def apply_submission(*, patient: Patient, submission: PatientRegistrationSubmission, actor) -> Patient:
    """Aplica ao cadastro os campos preenchidos pelo paciente."""

    locked = Patient.all_objects.select_for_update().get(pk=patient.pk)
    data = _load_payload(submission)
    for key, _label in PATIENT_FIELDS:
        value = data.get(key)
        if value in (None, ""):
            continue
        setattr(locked, key, value)
    submitted_address = {k: v for k, v in (data.get("address") or {}).items() if v not in (None, "")}
    if submitted_address:
        address = dict(locked.address) if isinstance(locked.address, dict) else {}
        address.update({key: submitted_address[key] for key, _ in ADDRESS_FIELDS if key in submitted_address})
        locked.address = address
    locked.consent_terms_accepted = True
    locked.consent_at = submission.consent_accepted_at
    cpf_taken = (
        bool(locked.cpf)
        and Patient.all_objects.filter(organization_id=locked.organization_id, cpf=locked.cpf)
        .exclude(pk=locked.pk)
        .exists()
    )
    if cpf_taken:
        raise RegistrationApplyConflict("Já existe outro paciente com este CPF nesta clínica.")
    try:
        locked.full_clean(exclude=["photo"])
        locked.save()
    except IntegrityError as exc:
        raise RegistrationApplyConflict("Já existe outro paciente com este CPF nesta clínica.") from exc
    submission.status = PatientRegistrationSubmission.Status.APPLIED
    submission.reviewed_by = actor
    submission.reviewed_at = timezone.now()
    submission.save(update_fields=["status", "reviewed_by", "reviewed_at"])
    return locked


def discard_submission(*, submission: PatientRegistrationSubmission, actor) -> None:
    submission.status = PatientRegistrationSubmission.Status.DISCARDED
    submission.reviewed_by = actor
    submission.reviewed_at = timezone.now()
    submission.payload = json.dumps({})
    submission.save(update_fields=["status", "reviewed_by", "reviewed_at", "payload"])
