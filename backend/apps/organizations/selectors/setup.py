"""Progresso do "Configure sua clínica", calculado a partir do que já existe."""

from __future__ import annotations

from typing import Any

from apps.organizations.selectors.clinic import get_clinic_profile

PATIENTS_GOAL = 5
SESSIONS_GOAL = 3


def clinic_setup(organization) -> dict[str, Any]:
    from apps.documents.models import DocumentTemplate
    from apps.finances.models import FiscalSettings
    from apps.patients.models import Patient
    from apps.scheduling.models import Appointment

    profile = get_clinic_profile(organization)
    address = profile.address or {}
    patients = Patient.objects.filter(organization=organization).count()
    appointments = Appointment.objects.filter(organization=organization).exclude(status=Appointment.Status.CANCELLED)
    has_series = appointments.filter(recurrence__isnull=False).exists()
    sessions = appointments.count()
    # O que falta em "Personalize sua clínica" aparece no próprio passo.
    missing = [
        label
        for label, filled in (
            ("logo", bool(profile.logo)),
            ("telefone", bool(organization.phone)),
            ("endereço", bool(address.get("street") and address.get("city"))),
        )
        if not filled
    ]
    skipped = profile.does_not_issue_invoices
    steps = [
        {"id": "patients", "done": patients >= PATIENTS_GOAL, "current": min(patients, PATIENTS_GOAL), "goal": PATIENTS_GOAL},
        # Uma série semanal já monta a agenda; sem série, algumas sessões avulsas bastam.
        {
            "id": "agenda",
            "done": has_series or sessions >= SESSIONS_GOAL,
            "current": min(sessions, SESSIONS_GOAL),
            "goal": SESSIONS_GOAL,
        },
        {"id": "clinic", "done": not missing, "missing": missing},
        {"id": "bank", "done": bool(profile.pix_key or profile.bank_account)},
        {
            "id": "documents",
            "done": DocumentTemplate.objects.filter(
                organization=organization, is_library_template=False
            ).exclude(status=DocumentTemplate.Status.ARCHIVED).exists(),
        },
        {
            "id": "invoice",
            "done": skipped
            or FiscalSettings.objects.filter(organization=organization, enabled=True).exists()
            or bool(organization.document and profile.tax_regime and profile.municipal_registration),
            "skipped": skipped,
        },
    ]
    done = sum(1 for step in steps if step["done"])
    return {
        "steps": steps,
        "done": done,
        "total": len(steps),
        "dismissed": profile.setup_dismissed_at is not None,
    }
