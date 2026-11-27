from django.urls import path

from apps.billing.api.public.views import PlanRegistrationView

from .api.email_verification import EmailConfirmView, EmailResendView
from .api.logout import LogoutView
from .api.mfa import (
    MFAConfirmView,
    MFADisableView,
    MFALoginView,
    MFARecoveryCodesView,
    MFASetupView,
    MFAStatusView,
)
from .api.onboarding import OnboardingView
from .api.privacy import (
    AccountDeletionRequestView,
    AccountExportView,
    ConnectedAccountDetailView,
    ConnectedAccountsView,
)
from .api.settings_views import (
    AvatarView,
    MeView,
    PaymentDetailsView,
    PracticeLogoView,
    PracticeSettingsView,
    RevokeOtherSessionsView,
)
from .api.social import (
    OAuthCallbackView,
    OAuthLinkView,
    OAuthPendingView,
    OAuthProvidersView,
    OAuthStartView,
)
from .api.views import (
    AuthSessionListView,
    AuthSessionRevokeView,
    ChangePasswordView,
    LoginView,
    LogoutAllView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    SafeTokenRefreshView,
    WorkingHoursDetailView,
    WorkingHoursListCreateView,
)

urlpatterns = [
    path("register/", PlanRegistrationView.as_view(), name="auth-register"),
    path("login/", LoginView.as_view(), name="auth-login"),
    path("login/mfa/", MFALoginView.as_view(), name="auth-login-mfa"),
    path("email/confirm/", EmailConfirmView.as_view(), name="auth-email-confirm"),
    path("email/resend/", EmailResendView.as_view(), name="auth-email-resend"),
    path("mfa/", MFAStatusView.as_view(), name="auth-mfa-status"),
    path("mfa/setup/", MFASetupView.as_view(), name="auth-mfa-setup"),
    path("mfa/confirm/", MFAConfirmView.as_view(), name="auth-mfa-confirm"),
    path("mfa/disable/", MFADisableView.as_view(), name="auth-mfa-disable"),
    path("mfa/recovery-codes/", MFARecoveryCodesView.as_view(), name="auth-mfa-recovery-codes"),
    path("oauth/providers/", OAuthProvidersView.as_view(), name="auth-oauth-providers"),
    path("oauth/pending/", OAuthPendingView.as_view(), name="auth-oauth-pending"),
    path("oauth/link/", OAuthLinkView.as_view(), name="auth-oauth-link"),
    path(
        "oauth/<slug:provider>/start/",
        OAuthStartView.as_view(),
        name="auth-oauth-start",
    ),
    path(
        "oauth/<slug:provider>/callback/",
        OAuthCallbackView.as_view(),
        name="auth-oauth-callback",
    ),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
    path("logout-all/", LogoutAllView.as_view(), name="auth-logout-all"),
    path("sessions/", AuthSessionListView.as_view(), name="auth-session-list"),
    path("sessions/revoke-others/", RevokeOtherSessionsView.as_view(), name="auth-session-revoke-others"),
    path(
        "sessions/<uuid:public_id>/revoke/",
        AuthSessionRevokeView.as_view(),
        name="auth-session-revoke",
    ),
    path(
        "token/refresh/",
        SafeTokenRefreshView.as_view(),
        name="token-refresh",
    ),
    path(
        "password/change/",
        ChangePasswordView.as_view(),
        name="auth-change-password",
    ),
    path(
        "password/reset/",
        PasswordResetRequestView.as_view(),
        name="auth-password-reset",
    ),
    path(
        "password/reset/confirm/",
        PasswordResetConfirmView.as_view(),
        name="auth-password-reset-confirm",
    ),
    path("me/", MeView.as_view(), name="user-me"),
    path("me/avatar/", AvatarView.as_view(), name="user-me-avatar"),
    path("me/export/", AccountExportView.as_view(), name="user-me-export"),
    path("me/deletion-request/", AccountDeletionRequestView.as_view(), name="user-me-deletion-request"),
    path("social-accounts/", ConnectedAccountsView.as_view(), name="auth-social-accounts"),
    path(
        "social-accounts/<slug:provider>/",
        ConnectedAccountDetailView.as_view(),
        name="auth-social-account-detail",
    ),
    path("settings/", PracticeSettingsView.as_view(), name="user-settings"),
    path("settings/logo/", PracticeLogoView.as_view(), name="user-settings-logo"),
    path("settings/payment/", PaymentDetailsView.as_view(), name="user-settings-payment"),
    path("onboarding/", OnboardingView.as_view(), name="user-onboarding"),
    path(
        "working-hours/",
        WorkingHoursListCreateView.as_view(),
        name="working-hours-list",
    ),
    path(
        "working-hours/<int:pk>/",
        WorkingHoursDetailView.as_view(),
        name="working-hours-detail",
    ),
]
