"""Cadastros iniciais das organizações existentes e ligação do histórico.

Só acrescenta: códigos e nomes já gravados continuam como estão.
"""

from django.db import migrations

TYPES = (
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
INSURANCES = (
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


def seed(apps, schema_editor):
    Organization = apps.get_model("organizations", "Organization")
    ServiceType = apps.get_model("agenda", "ServiceType")
    HealthInsurance = apps.get_model("agenda", "HealthInsurance")
    Appointment = apps.get_model("agenda", "Appointment")
    Recurrence = apps.get_model("agenda", "AppointmentRecurrence")
    Patient = apps.get_model("patients", "Patient")

    for organization in Organization.objects.iterator():
        if not ServiceType.objects.filter(organization=organization).exists():
            ServiceType.objects.bulk_create(
                ServiceType(organization=organization, name=name, kind=kind, duration_minutes=minutes, is_system=system)
                for name, kind, minutes, system in TYPES
            )
        for item in ServiceType.objects.filter(organization=organization, is_system=True):
            for model in (Appointment, Recurrence):
                model.objects.filter(
                    organization=organization, appointment_type=item.kind, service_type__isnull=True
                ).update(service_type=item)
        known = {
            name.lower() for name in HealthInsurance.objects.filter(organization=organization).values_list("name", flat=True)
        }
        used = (
            Patient.objects.filter(organization=organization)
            .exclude(insurance_name="")
            .order_by("insurance_name")
            .values_list("insurance_name", flat=True)
            .distinct()
        )
        # Os nomes já usados pelos pacientes vêm antes, para prevalecer a grafia deles.
        for raw in [*used, *INSURANCES]:
            name = raw.strip()
            if name and name.lower() not in known:
                known.add(name.lower())
                HealthInsurance.objects.create(organization=organization, name=name)


class Migration(migrations.Migration):
    dependencies = [
        ("agenda", "0014_catalogs"),
        ("organizations", "0002_clinic_profile"),
        ("patients", "0011_patient_registration_submission"),
    ]

    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
