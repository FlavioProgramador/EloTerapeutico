"""Salvar Configurações depois do onboarding não pode reabrir o assistente."""

from __future__ import annotations

import pytest

from apps.organizations.models import Organization, OrganizationMembership
from apps.organizations.services.onboarding import complete_onboarding, update_onboarding
from apps.users.models import User

pytestmark = pytest.mark.django_db


@pytest.fixture
def owner_context():
    user = User.objects.create_user(
        email="onboarding.ficticio@example.test",
        full_name="Pessoa Onboarding",
        password="".join(["Onb", "Pass", "2026!"]),
    )
    organization = Organization.objects.create(
        name="Clínica Fictícia",
        slug=f"clinica-ficticia-{user.pk}",
        organization_type=Organization.Type.INDIVIDUAL,
        created_by=user,
    )
    membership = OrganizationMembership.objects.create(
        organization=organization,
        user=user,
        role=OrganizationMembership.Role.OWNER,
        status=OrganizationMembership.Status.ACTIVE,
        is_default=True,
    )
    return user, organization, membership


def test_wizard_steps_keep_onboarding_in_progress(owner_context):
    user, organization, membership = owner_context
    update_onboarding(
        actor=user,
        organization=organization,
        membership=membership,
        data={"step": 3, "settings": {"default_appointment_duration": 50}},
    )
    organization.refresh_from_db()
    assert organization.onboarding_status == Organization.OnboardingStatus.IN_PROGRESS
    assert organization.onboarding_step == 3


def test_settings_saved_after_completion_do_not_reopen_onboarding(owner_context):
    user, organization, membership = owner_context
    update_onboarding(
        actor=user,
        organization=organization,
        membership=membership,
        data={"professional_profile": {"display_name": "Pessoa Onboarding"}},
    )
    complete_onboarding(actor=user, organization=organization, membership=membership)

    update_onboarding(
        actor=user,
        organization=organization,
        membership=membership,
        data={"step": 2, "settings": {"send_appointment_reminders": False}},
    )
    update_onboarding(
        actor=user,
        organization=organization,
        membership=membership,
        data={"professional_profile": {"bio": "Texto fictício."}},
    )

    organization.refresh_from_db()
    assert organization.onboarding_status == Organization.OnboardingStatus.COMPLETED
    assert organization.onboarding_step == 6
    assert organization.onboarding_completed_at is not None
    assert organization.settings.send_appointment_reminders is False
