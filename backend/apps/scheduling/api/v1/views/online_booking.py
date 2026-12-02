"""Agendamento online pelo paciente."""

from apps.scheduling.api.views.online_booking import (
    OnlineBookingInterestViewSet,
    OnlineBookingProfileView,
    OnlineBookingRequestViewSet,
    PublicBookingContextView,
    PublicBookingInterestView,
    PublicBookingPhotoView,
    PublicBookingRequestView,
    PublicBookingSlotsView,
)

__all__ = [
    "OnlineBookingProfileView",
    "OnlineBookingInterestViewSet",
    "OnlineBookingRequestViewSet",
    "PublicBookingContextView",
    "PublicBookingInterestView",
    "PublicBookingPhotoView",
    "PublicBookingRequestView",
    "PublicBookingSlotsView",
]
