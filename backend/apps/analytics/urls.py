from django.urls import path

from .views import SiteEventView

urlpatterns = [
    path("event/", SiteEventView.as_view(), name="site-metrics-event"),
]
