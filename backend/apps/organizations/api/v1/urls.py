"""Rotas versionadas do domínio de organizações."""

from django.urls import path

from .clinic_views import (
    ClinicBankView,
    ClinicHolidayDetailView,
    ClinicHolidaysView,
    ClinicLogoView,
    ClinicNationalHolidaysView,
    ClinicProfessionalView,
    ClinicSetupView,
    ClinicView,
)
from .closure_views import OrganizationClosureView
from .security_views import OrganizationSecurityView
from .views import (
    InvitationAcceptView,
    InvitationPreviewView,
    OrganizationActivateView,
    OrganizationContextView,
    OrganizationDetailView,
    OrganizationInvitationActionView,
    OrganizationInvitationsView,
    OrganizationListCreateView,
    OrganizationMemberDetailView,
    OrganizationMembersView,
    OrganizationOnboardingCompleteView,
    OrganizationOnboardingView,
    OrganizationSettingsView,
    ProfessionalProfileView,
)

app_name = "organizations"

urlpatterns = [
    path("", OrganizationListCreateView.as_view(), name="list-create"),
    path("context/", OrganizationContextView.as_view(), name="context"),
    path("<uuid:organization_id>/", OrganizationDetailView.as_view(), name="detail"),
    path(
        "<uuid:organization_id>/activate/",
        OrganizationActivateView.as_view(),
        name="activate",
    ),
    path(
        "<uuid:organization_id>/members/",
        OrganizationMembersView.as_view(),
        name="members",
    ),
    path(
        "<uuid:organization_id>/members/<uuid:membership_id>/",
        OrganizationMemberDetailView.as_view(),
        name="member-detail",
    ),
    path(
        "<uuid:organization_id>/invitations/",
        OrganizationInvitationsView.as_view(),
        name="invitations",
    ),
    path(
        "<uuid:organization_id>/invitations/<uuid:invitation_id>/<str:action>/",
        OrganizationInvitationActionView.as_view(),
        name="invitation-action",
    ),
    path(
        "<uuid:organization_id>/settings/",
        OrganizationSettingsView.as_view(),
        name="settings",
    ),
    path(
        "<uuid:organization_id>/professional-profile/",
        ProfessionalProfileView.as_view(),
        name="professional-profile",
    ),
    path("<uuid:organization_id>/security/", OrganizationSecurityView.as_view(), name="security"),
    path("<uuid:organization_id>/closure/", OrganizationClosureView.as_view(), name="closure"),
    path("<uuid:organization_id>/clinic/", ClinicView.as_view(), name="clinic"),
    path("<uuid:organization_id>/clinic/setup/", ClinicSetupView.as_view(), name="clinic-setup"),
    path("<uuid:organization_id>/clinic/bank/", ClinicBankView.as_view(), name="clinic-bank"),
    path("<uuid:organization_id>/clinic/logo/", ClinicLogoView.as_view(), name="clinic-logo"),
    path(
        "<uuid:organization_id>/clinic/professional/",
        ClinicProfessionalView.as_view(),
        name="clinic-professional",
    ),
    path("<uuid:organization_id>/holidays/", ClinicHolidaysView.as_view(), name="holidays"),
    path(
        "<uuid:organization_id>/holidays/national/",
        ClinicNationalHolidaysView.as_view(),
        name="holidays-national",
    ),
    path(
        "<uuid:organization_id>/holidays/<int:holiday_id>/",
        ClinicHolidayDetailView.as_view(),
        name="holiday-detail",
    ),
    path(
        "<uuid:organization_id>/onboarding/",
        OrganizationOnboardingView.as_view(),
        name="onboarding",
    ),
    path(
        "<uuid:organization_id>/onboarding/complete/",
        OrganizationOnboardingCompleteView.as_view(),
        name="onboarding-complete",
    ),
    path(
        "invitations/preview/",
        InvitationPreviewView.as_view(),
        name="invitation-preview",
    ),
    path(
        "invitations/accept/",
        InvitationAcceptView.as_view(),
        name="invitation-accept",
    ),
]
