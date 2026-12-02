"""Contratos públicos de views da API v1 de scheduling."""

from .agenda_settings import AgendaSettingsView
from .appointments import AppointmentViewSet
from .online_booking import (
    OnlineBookingInterestViewSet,
    OnlineBookingProfileView,
    OnlineBookingRequestViewSet,
    PublicBookingContextView,
    PublicBookingInterestView,
    PublicBookingPhotoView,
    PublicBookingRequestView,
    PublicBookingSlotsView,
)
from .package_sessions import PackageSessionViewSet
from .packages import PatientPackageViewSet
from .recurrences import AppointmentRecurrenceViewSet
from .reminders import AppointmentReminderViewSet
from .rooms import RoomViewSet
from .schedule_blocks import ScheduleBlockViewSet
from .telemedicine import (
    LiveKitWebhookView,
    TelemedicineAccessView,
    TelemedicinePublicConsentView,
    TelemedicinePublicExchangeView,
    TelemedicinePublicJoinView,
    TelemedicinePublicLeaveView,
    TelemedicineRoomViewSet,
)
from .telemedicine_metrics import TelemedicineOperationalMetricsView
from .waitlist import WaitlistEntryViewSet

__all__ = [
    "AgendaSettingsView",
    "AppointmentRecurrenceViewSet",
    "AppointmentReminderViewSet",
    "AppointmentViewSet",
    "LiveKitWebhookView",
    "PackageSessionViewSet",
    "PatientPackageViewSet",
    "RoomViewSet",
    "ScheduleBlockViewSet",
    "TelemedicineAccessView",
    "TelemedicineOperationalMetricsView",
    "TelemedicinePublicConsentView",
    "TelemedicinePublicExchangeView",
    "TelemedicinePublicJoinView",
    "TelemedicinePublicLeaveView",
    "TelemedicineRoomViewSet",
    "WaitlistEntryViewSet",
    "OnlineBookingProfileView",
    "OnlineBookingInterestViewSet",
    "OnlineBookingRequestViewSet",
    "PublicBookingInterestView",
    "PublicBookingPhotoView",
    "PublicBookingContextView",
    "PublicBookingRequestView",
    "PublicBookingSlotsView",
]
