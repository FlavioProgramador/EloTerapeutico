"""Feed .ics público da agenda (link secreto por terapeuta)."""

from django.urls import path

from apps.scheduling.api.v1.views.calendar_sync import PublicCalendarFeedView

urlpatterns = [
    path("<str:token>.ics", PublicCalendarFeedView.as_view(), name="public-calendar-feed"),
]
