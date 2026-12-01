"""Casos de uso dos dados da clínica e dos feriados."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any

from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.organizations.models import (
    ClinicHoliday,
    ClinicProfile,
    Organization,
    OrganizationMembership,
    ProfessionalProfile,
)

from .audit import audit_organization_action

ORGANIZATION_FIELDS = frozenset({"name", "legal_name", "document", "email", "phone", "timezone"})

UF_TIMEZONES = {
    **dict.fromkeys("DF GO MG RJ SP PR SC RS ES".split(), "America/Sao_Paulo"),
    **dict.fromkeys("PA AP".split(), "America/Belem"),
    **dict.fromkeys("CE MA PB PI RN".split(), "America/Fortaleza"),
    **dict.fromkeys("AL SE".split(), "America/Maceio"),
    "AC": "America/Rio_Branco",
    "AM": "America/Manaus",
    "BA": "America/Bahia",
    "MS": "America/Campo_Grande",
    "MT": "America/Cuiaba",
    "PE": "America/Recife",
    "RO": "America/Porto_Velho",
    "RR": "America/Boa_Vista",
    "TO": "America/Araguaina",
}

NATIONAL_HOLIDAYS = (
    (1, 1, "Confraternização Universal"),
    (4, 21, "Tiradentes"),
    (5, 1, "Dia do Trabalho"),
    (9, 7, "Independência do Brasil"),
    (10, 12, "Nossa Senhora Aparecida"),
    (11, 2, "Finados"),
    (11, 15, "Proclamação da República"),
    (11, 20, "Dia da Consciência Negra"),
    (12, 25, "Natal"),
)


def ensure_clinic_profile(organization) -> ClinicProfile:
    profile, _ = ClinicProfile.objects.get_or_create(organization=organization)
    return profile


def _audit(*, actor, organization, request, operation: str, fields) -> None:
    # Só os nomes dos campos: valores (banco, documento) nunca vão para a auditoria.
    audit_organization_action(
        action="UPDATE",
        actor=actor,
        organization=organization,
        request=request,
        metadata={"operation": operation, "changed_fields": ",".join(sorted(fields))[:400]},
    )


@transaction.atomic
def update_clinic(*, actor, organization, data: dict[str, Any], request=None) -> ClinicProfile:
    organization = Organization.objects.select_for_update().get(pk=organization.pk)
    profile = ensure_clinic_profile(organization)
    data = dict(data)
    old_state = (profile.address or {}).get("state", "")
    state = (data.get("address") or {}).get("state", "")
    if "timezone" not in data and state and state != old_state:
        data["timezone"] = UF_TIMEZONES[state]

    organization_fields = [field for field in data if field in ORGANIZATION_FIELDS]
    for field in organization_fields:
        setattr(organization, field, data[field])
    if organization_fields:
        organization.save(update_fields=[*organization_fields, "updated_at"])
    profile_fields = [field for field in data if field not in ORGANIZATION_FIELDS]
    for field in profile_fields:
        setattr(profile, field, data[field])
    if profile_fields:
        profile.save(update_fields=[*profile_fields, "updated_at"])
    profile.organization = organization
    _audit(actor=actor, organization=organization, request=request, operation="clinic_updated", fields=data)
    return profile


@transaction.atomic
def update_clinic_bank(*, actor, organization, data: dict[str, Any], request=None) -> ClinicProfile:
    profile = ensure_clinic_profile(organization)
    for field, value in data.items():
        setattr(profile, field, value)
    profile.save(update_fields=[*data, "updated_at"])
    _audit(actor=actor, organization=organization, request=request, operation="clinic_bank_updated", fields=data)
    return profile


@transaction.atomic
def update_clinic_professional(*, membership: OrganizationMembership, data: dict[str, Any], request=None) -> None:
    from apps.users.models import PracticeSettings

    user = membership.user
    user_fields = [field for field in ("council_type", "crp_number") if field in data]
    for field in user_fields:
        setattr(user, field, data[field])
    if user_fields:
        user.save(update_fields=user_fields)
    profile, _ = ProfessionalProfile.objects.get_or_create(
        membership=membership, defaults={"display_name": user.full_name[:160]}
    )
    for source, target in (
        ("council_type", "council_type"),
        ("crp_number", "council_number"),
        ("council_region", "council_region"),
    ):
        if source in data:
            setattr(profile, target, data[source])
    profile.save()
    if "cpf" in data:
        # O CPF do profissional alimenta recibos e Carnê-Leão; o documento da clínica é outro.
        practice, _ = PracticeSettings.objects.get_or_create(user=user, defaults={"email": user.email})
        practice.document = data["cpf"]
        practice.save(update_fields=["document", "updated_at"])
    _audit(
        actor=user,
        organization=membership.organization,
        request=request,
        operation="clinic_professional_updated",
        fields=data,
    )


@transaction.atomic
def save_holiday(
    *, actor, organization, data: dict[str, Any], holiday: ClinicHoliday | None = None, request=None
) -> ClinicHoliday:
    target = holiday or ClinicHoliday(organization=organization)
    for field, value in data.items():
        setattr(target, field, value)
    target.clean()
    try:
        with transaction.atomic():
            target.save()
    except IntegrityError as exc:
        raise ValidationError({"date": "Este feriado já está cadastrado nessa data."}) from exc
    _audit(actor=actor, organization=organization, request=request, operation="clinic_holiday_saved", fields=data)
    return target


@transaction.atomic
def delete_holiday(*, actor, organization, holiday: ClinicHoliday, request=None) -> None:
    holiday.delete()
    _audit(actor=actor, organization=organization, request=request, operation="clinic_holiday_deleted", fields=["id"])


def good_friday(year: int) -> date:
    a, b, c = year % 19, year // 100, year % 100
    d, e = b // 4, b % 4
    g = (8 * b + 13) // 25
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    m = (32 + 2 * e + 2 * i - h - k) % 7
    n = (a + 11 * h + 22 * m) // 451
    month, day = divmod(h + m - 7 * n + 114, 31)
    return date(year, month, day + 1) - timedelta(days=2)


@transaction.atomic
def add_national_holidays(*, actor, organization, year: int, request=None) -> int:
    """Inclui os feriados nacionais que faltam; não altera os que já existem."""

    Organization.objects.select_for_update().get(pk=organization.pk)
    existing = list(ClinicHoliday.objects.filter(organization=organization))
    wanted = [(date(year, month, day), name, True) for month, day, name in NATIONAL_HOLIDAYS]
    wanted += [(good_friday(value), "Sexta-feira Santa", False) for value in (year, year + 1)]
    missing = [
        ClinicHoliday(organization=organization, date=day, name=name, repeats_yearly=repeats)
        for day, name, repeats in wanted
        # A mesma data já cadastrada (com qualquer nome) não é duplicada.
        if not any(row.matches(day) for row in existing)
    ]
    created = ClinicHoliday.objects.bulk_create(missing)
    _audit(
        actor=actor, organization=organization, request=request, operation="national_holidays_added", fields=["date"]
    )
    return len(created)


@transaction.atomic
def update_clinic_setup(
    *, actor, organization, dismissed: bool | None, does_not_issue_invoices: bool | None, request=None
) -> ClinicProfile:
    """Dispensa (ou traz de volta) o "Configure sua clínica" e guarda "Não emito nota"."""

    profile = ensure_clinic_profile(organization)
    fields: list[str] = []
    if dismissed is not None:
        profile.setup_dismissed_at = timezone.now() if dismissed else None
        fields.append("setup_dismissed_at")
    if does_not_issue_invoices is not None:
        profile.does_not_issue_invoices = does_not_issue_invoices
        fields.append("does_not_issue_invoices")
    if fields:
        profile.save(update_fields=[*fields, "updated_at"])
        _audit(actor=actor, organization=organization, request=request, operation="clinic_setup_updated", fields=fields)
    return profile
