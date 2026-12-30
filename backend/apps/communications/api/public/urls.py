from django.urls import path

from apps.communications.views import PublicCommunicationActionView
from apps.communications.views.patient_portal import (
    PatientPortalActionView,
    PatientPortalBookView,
    PatientPortalExchangeView,
    PatientPortalLogoutView,
    PatientPortalOverviewView,
    PatientPortalRequestLinkView,
    PatientPortalSlotsView,
    PatientPortalTaskView,
)

urlpatterns = [
    path("portal/request-link/", PatientPortalRequestLinkView.as_view(), name="patient-portal-request-link"),
    path("portal/exchange/", PatientPortalExchangeView.as_view(), name="patient-portal-exchange"),
    path("portal/me/", PatientPortalOverviewView.as_view(), name="patient-portal-overview"),
    path("portal/action/", PatientPortalActionView.as_view(), name="patient-portal-action"),
    path("portal/slots/", PatientPortalSlotsView.as_view(), name="patient-portal-slots"),
    path("portal/book/", PatientPortalBookView.as_view(), name="patient-portal-book"),
    path("portal/task/", PatientPortalTaskView.as_view(), name="patient-portal-task"),
    path("portal/logout/", PatientPortalLogoutView.as_view(), name="patient-portal-logout"),
    path(
        "actions/<str:token>/",
        PublicCommunicationActionView.as_view(),
        name="public-communication-action",
    ),
    path(
        "actions/<str:token>/<str:action>/",
        PublicCommunicationActionView.as_view(),
        name="public-communication-action-submit",
    ),
]
