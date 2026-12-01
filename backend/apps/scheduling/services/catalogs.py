"""Regras dos cadastros da agenda: padrões, convênios e sugestão de valor."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from django.db import transaction

from apps.patients.models import Patient
from apps.scheduling.models import HealthInsurance, InsurancePrice, ServiceType

DEFAULT_SERVICE_TYPES = (
    ("Avaliação", "assessment", 60, True),
    ("Psicoterapia", "psychotherapy", 50, True),
    ("Retorno", "follow_up", 30, True),
    ("Orientação", "guidance", 50, True),
    ("Sessão em grupo", "group", 90, True),
    ("Outro", "other", 50, True),
    ("Fonoaudiologia", "other", 50, False),
    ("Psicopedagogia", "other", 50, False),
    ("Terapia ocupacional", "other", 50, False),
)

DEFAULT_INSURANCES = (
    "Amil",
    "Bradesco Saúde",
    "Cassi",
    "Geap",
    "Hapvida",
    "NotreDame Intermédica",
    "Porto Saúde",
    "SulAmérica",
    "Unimed",
)


def seed_agenda_catalogs(organization) -> None:
    """Cadastros iniciais de uma organização nova. Nenhum valor vem preenchido."""

    ServiceType.objects.bulk_create(
        [
            ServiceType(organization=organization, name=name, kind=kind, duration_minutes=minutes, is_system=system)
            for name, kind, minutes, system in DEFAULT_SERVICE_TYPES
        ]
    )
    HealthInsurance.objects.bulk_create(
        [HealthInsurance(organization=organization, name=name) for name in DEFAULT_INSURANCES]
    )


def default_service_type(organization, kind: str) -> ServiceType | None:
    return ServiceType.objects.filter(organization=organization, kind=kind, is_system=True).first()


@transaction.atomic
def save_insurance(*, instance: HealthInsurance | None, organization, data: dict[str, Any]) -> HealthInsurance:
    """Grava o convênio e troca a tabela de valores quando enviada."""

    prices = data.pop("prices", None)
    if instance is None:
        instance = HealthInsurance.objects.create(organization=organization, **data)
    else:
        instance = HealthInsurance.objects.select_for_update().get(pk=instance.pk)
        old_name = instance.name
        for field, value in data.items():
            setattr(instance, field, value)
        instance.save()
        if instance.name != old_name:
            Patient.objects.filter(organization=organization, insurance_name__iexact=old_name).update(
                insurance_name=instance.name
            )
    if prices is not None:
        instance.prices.all().delete()
        InsurancePrice.objects.bulk_create([InsurancePrice(insurance=instance, **item) for item in prices])
    return instance


def insurance_in_use(insurance: HealthInsurance) -> bool:
    return Patient.objects.filter(
        organization=insurance.organization, insurance_name__iexact=insurance.name
    ).exists()


def suggest_session(*, organization, therapist, patient, service_type: ServiceType | None) -> dict[str, Any]:
    """Duração e valor sugeridos, do mais específico ao mais geral.

    Convênio e tipo → valor do paciente → tipo → padrão do profissional.
    """

    duration = service_type.duration_minutes if service_type else None
    if patient is not None and service_type and patient.payer_type == Patient.PayerType.INSURANCE:
        price = InsurancePrice.objects.filter(
            insurance__organization=organization,
            insurance__is_active=True,
            insurance__name__iexact=patient.insurance_name,
            service_type=service_type,
        ).first()
        if price:
            return {"duration_minutes": duration, "value": str(price.amount), "source": "insurance"}
    candidates = (
        ("patient", patient.session_value if patient is not None else None),
        ("service_type", service_type.default_value if service_type else None),
        ("default", therapist.default_session_value if therapist is not None else None),
    )
    for source, value in candidates:
        if value and value > 0:
            return {
                "duration_minutes": duration,
                "value": str(Decimal(value).quantize(Decimal("0.01"))),
                "source": source,
            }
    return {"duration_minutes": duration, "value": None, "source": None}
