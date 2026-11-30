"""Toda organização nova nasce com os cadastros iniciais."""

from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.organizations.models import Organization
from apps.organizations.services.catalogs import seed_catalogs


@receiver(post_save, sender=Organization, dispatch_uid="organizations_seed_catalogs")
def seed_new_organization(sender, instance, created, raw=False, **kwargs):
    if created and not raw:
        seed_catalogs(instance)
