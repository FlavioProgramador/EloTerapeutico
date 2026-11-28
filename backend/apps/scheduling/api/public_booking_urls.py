"""Rotas públicas do agendamento online (sem sessão, com limite por IP)."""

from django.urls import path

from apps.scheduling.api.v1.views import PublicBookingContextView, PublicBookingRequestView, PublicBookingSlotsView

urlpatterns = [
    path("<slug:slug>/", PublicBookingContextView.as_view(), name="public-booking-context"),
    path("<slug:slug>/<uuid:public_id>/slots/", PublicBookingSlotsView.as_view(), name="public-booking-slots"),
    path("<slug:slug>/<uuid:public_id>/request/", PublicBookingRequestView.as_view(), name="public-booking-request"),
]
