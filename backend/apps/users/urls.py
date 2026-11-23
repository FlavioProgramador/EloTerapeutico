from django.urls import path

from apps.billing.api.public.views import PlanRegistrationView

from .api.logout import LogoutView
from .api.onboarding import OnboardingView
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
    MeView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    PracticeSettingsView,
    SafeTokenRefreshView,
    WorkingHoursDetailView,
    WorkingHoursListCreateView,
)

urlpatterns = [
    path("register/", PlanRegistrationView.as_view(), name="auth-register"),
    path("login/", LoginView.as_view(), name="auth-login"),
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
    path("settings/", PracticeSettingsView.as_view(), name="user-settings"),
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
