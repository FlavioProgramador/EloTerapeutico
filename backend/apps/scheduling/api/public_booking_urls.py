"""Rotas públicas do agendamento online (sem sessão, com limite por IP)."""

from django.urls import path

from apps.scheduling.api.v1.views import (
    PublicBookingContextView,
    PublicBookingInterestView,
    PublicBookingPhotoView,
    PublicBookingRequestView,
    PublicBookingSlotsView,
)
from apps.scheduling.api.views.booking_page import PublicBookingCodeView, PublicBookingImageView

urlpatterns = [
    path("<slug:slug>/code/", PublicBookingCodeView.as_view(), name="public-booking-code"),
    path("<slug:slug>/images/<slug:kind>/", PublicBookingImageView.as_view(), name="public-booking-image"),
    path("<slug:slug>/", PublicBookingContextView.as_view(), name="public-booking-context"),
    path("<slug:slug>/<uuid:public_id>/slots/", PublicBookingSlotsView.as_view(), name="public-booking-slots"),
    path("<slug:slug>/<uuid:public_id>/request/", PublicBookingRequestView.as_view(), name="public-booking-request"),
    path("<slug:slug>/<uuid:public_id>/interest/", PublicBookingInterestView.as_view(), name="public-booking-interest"),
    path("<slug:slug>/<uuid:public_id>/photo/", PublicBookingPhotoView.as_view(), name="public-booking-photo"),
]
