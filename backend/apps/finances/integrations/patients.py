"""O financeiro acompanha a troca de terapeuta do paciente."""

from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.finances.services.monthly_subscriptions import follow_patient_therapist
from apps.patients.models import Patient


@receiver(post_save, sender=Patient, dispatch_uid="finances.patient.therapist")
def move_subscriptions_to_the_current_therapist(sender, instance, created, update_fields=None, raw=False, **kwargs):
    if raw or created or (update_fields is not None and "therapist" not in update_fields):
        return
    follow_patient_therapist(patient_id=instance.pk)
