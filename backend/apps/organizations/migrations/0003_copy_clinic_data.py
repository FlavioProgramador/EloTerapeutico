"""Copia os dados do consultório do proprietário para a clínica. Não apaga a origem."""

from datetime import time

from django.db import migrations

PROFILE_FIELDS = (
    "address",
    "pix_key_type",
    "pix_key",
    "bank_code",
    "bank_name",
    "bank_agency",
    "bank_account",
    "bank_account_type",
    "account_holder_name",
    "account_holder_document",
    "payment_instructions",
)
ORGANIZATION_FIELDS = {"legal_name": "trade_name", "document": "document", "email": "email", "phone": "phone"}


def copy_clinic_data(apps, schema_editor):
    Organization = apps.get_model("organizations", "Organization")
    Membership = apps.get_model("organizations", "OrganizationMembership")
    ClinicProfile = apps.get_model("organizations", "ClinicProfile")
    PracticeSettings = apps.get_model("users", "PracticeSettings")
    WorkingHours = apps.get_model("users", "WorkingHours")
    AgendaPreferences = apps.get_model("agenda", "AgendaPreferences")

    for organization in Organization.objects.iterator():
        owner_id = (
            Membership.objects.filter(organization=organization, role="owner", status="active")
            .order_by("created_at")
            .values_list("user_id", flat=True)
            .first()
        )
        if owner_id is None or ClinicProfile.objects.filter(organization=organization).exists():
            continue
        profile = ClinicProfile(organization=organization)
        practice = PracticeSettings.objects.filter(user_id=owner_id).first()
        if practice:
            for field in PROFILE_FIELDS:
                setattr(profile, field, getattr(practice, field))
            # Mesmo arquivo: a exclusão só ocorre quando ninguém mais o usa.
            profile.logo = practice.logo.name if practice.logo else None
            changed = []
            for target, source in ORGANIZATION_FIELDS.items():
                if not getattr(organization, target) and getattr(practice, source):
                    setattr(organization, target, getattr(practice, source))
                    changed.append(target)
            if changed:
                organization.save(update_fields=changed)
        profile.opening_hours = [
            {"weekday": row.weekday, "start": f"{row.start_time:%H:%M}", "end": f"{row.end_time:%H:%M}"}
            for row in WorkingHours.objects.filter(therapist_id=owner_id, is_active=True).order_by("weekday")
        ]
        preferences = AgendaPreferences.objects.filter(user_id=owner_id).first()
        if preferences and preferences.day_start_hour < preferences.day_end_hour:
            profile.day_start = time(preferences.day_start_hour)
            profile.day_end = time(23, 59) if preferences.day_end_hour >= 24 else time(preferences.day_end_hour)
        profile.save()


class Migration(migrations.Migration):
    dependencies = [
        ("organizations", "0002_clinic_profile"),
        ("users", "0010_settings_profile_practice_payment"),
        ("agenda", "0009_agenda_preferences"),
    ]

    operations = [migrations.RunPython(copy_clinic_data, migrations.RunPython.noop)]
