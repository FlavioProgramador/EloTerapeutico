"""Rotas REST v1 do domínio de scheduling."""

from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.scheduling.api.views.booking_page import (
    BookingPageImageView,
    BookingPageProfessionalView,
    BookingPageView,
)

from .views import (
    AgendaSettingsView,
    AppointmentRecurrenceViewSet,
    AppointmentReminderViewSet,
    AppointmentViewSet,
    LiveKitWebhookView,
    OnlineBookingInterestViewSet,
    OnlineBookingProfileView,
    OnlineBookingRequestViewSet,
    PackageSessionViewSet,
    PatientPackageViewSet,
    RoomViewSet,
    ScheduleBlockViewSet,
    TelemedicineAccessView,
    TelemedicineOperationalMetricsView,
    TelemedicinePublicConsentView,
    TelemedicinePublicExchangeView,
    TelemedicinePublicJoinView,
    TelemedicinePublicLeaveView,
    TelemedicineRoomViewSet,
    WaitlistEntryViewSet,
)
from .views.calendar_sync import CalendarSyncView
from .views.catalogs import BookingSuggestionView, HealthInsuranceViewSet, ServiceTypeViewSet

router = DefaultRouter()
router.register(r"appointments", AppointmentViewSet, basename="appointment")
router.register(
    r"appointment-recurrences",
    AppointmentRecurrenceViewSet,
    basename="appointment-recurrence",
)
router.register(r"schedule-blocks", ScheduleBlockViewSet, basename="schedule-block")
router.register(r"rooms", RoomViewSet, basename="agenda-room")
router.register(r"patient-packages", PatientPackageViewSet, basename="patient-package")
router.register(r"package-sessions", PackageSessionViewSet, basename="package-session")
router.register(r"telemedicine", TelemedicineRoomViewSet, basename="telemedicine")
router.register(r"reminders", AppointmentReminderViewSet, basename="appointment-reminder")
router.register(r"service-types", ServiceTypeViewSet, basename="service-type")
router.register(r"insurances", HealthInsuranceViewSet, basename="insurance")
router.register(r"waitlist", WaitlistEntryViewSet, basename="waitlist")
router.register(r"online-booking/requests", OnlineBookingRequestViewSet, basename="online-booking-request")
router.register(r"online-booking/interests", OnlineBookingInterestViewSet, basename="online-booking-interest")

urlpatterns = [
    path("agenda-settings/", AgendaSettingsView.as_view(), name="agenda-settings"),
    path("online-booking/profile/", OnlineBookingProfileView.as_view(), name="online-booking-profile"),
    path("booking-page/", BookingPageView.as_view(), name="booking-page"),
    path("booking-page/professionals/", BookingPageProfessionalView.as_view(), name="booking-page-professionals"),
    path("booking-page/images/<slug:kind>/", BookingPageImageView.as_view(), name="booking-page-image"),
    path("booking-suggestion/", BookingSuggestionView.as_view(), name="booking-suggestion"),
    path("calendar-sync/", CalendarSyncView.as_view(), name="calendar-sync"),
    path(
        "telemedicine/operational-metrics/",
        TelemedicineOperationalMetricsView.as_view(),
        name="telemedicine-operational-metrics",
    ),
    path(
        "telemedicine/public/exchange/",
        TelemedicinePublicExchangeView.as_view(),
        name="telemedicine-public-exchange",
    ),
    path(
        "telemedicine/public/consent/",
        TelemedicinePublicConsentView.as_view(),
        name="telemedicine-public-consent",
    ),
    path(
        "telemedicine/public/join/",
        TelemedicinePublicJoinView.as_view(),
        name="telemedicine-public-join",
    ),
    path(
        "telemedicine/public/leave/",
        TelemedicinePublicLeaveView.as_view(),
        name="telemedicine-public-leave",
    ),
    path(
        "integrations/livekit/webhook/",
        LiveKitWebhookView.as_view(),
        name="livekit-webhook",
    ),
    path(
        "telemedicine-access/<str:role>/<uuid:token>/",
        TelemedicineAccessView.as_view(),
        name="telemedicine-access",
    ),
    path("", include(router.urls)),
]
