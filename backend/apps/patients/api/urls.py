from django.urls import include, path
from rest_framework.routers import DefaultRouter

from apps.organizations.services.tenant_context import ensure_request_organization
from apps.patients.actions.data_export import PatientDataExportActions
from apps.patients.api.serializers.form_serializers import PatientFormSerializer
from apps.patients.api.serializers.legacy_serializers import PatientDetailSerializer
from apps.patients.api.serializers.list_serializers import PatientReferenceListSerializer
from apps.patients.api.views.dashboard_actions import PatientDashboardActions
from apps.patients.api.views.export_actions import PatientExportActions
from apps.patients.api.views.patient_viewset import PatientViewSet
from apps.patients.api.views.registration_public import (
    PatientRegistrationPublicContextView,
    PatientRegistrationPublicSubmitView,
)
from apps.patients.api.views.reminder_view import PatientReminderView
from apps.patients.selectors.dashboard_queries import annotate_dashboard, annotate_essential, annotate_list
from apps.patients.selectors.patients import patients_accessible_to


class PatientDashboardViewSet(
    PatientDashboardActions,
    PatientExportActions,
    PatientDataExportActions,
    PatientViewSet,
):
    def get_queryset(self):
        organization, membership = ensure_request_organization(
            request=self.request,
            required=True,
        )
        requested_statuses = set(self.request.query_params.getlist("status"))
        include_deleted = self.action in {"restore", "export_data"} or bool(
            requested_statuses.intersection({"archived", "inactive"})
        )
        queryset = patients_accessible_to(
            self.request.user,
            organization=organization,
            membership=membership,
            include_deleted=include_deleted,
        )

        if self.action == "dashboard_metrics":
            return queryset.order_by("full_name")

        if self.action == "list":
            return annotate_list(queryset.order_by("full_name"))
        if self.action == "export_csv":
            return annotate_essential(queryset.order_by("full_name"))

        return annotate_dashboard(queryset.order_by("full_name"))

    def get_serializer_class(self):
        if self.action in {"list", "retrieve"} and self._is_administrative_member():
            return super().get_serializer_class()
        if self.action == "list":
            return PatientReferenceListSerializer
        if self.action in ["create", "update", "partial_update"]:
            return PatientFormSerializer
        return PatientDetailSerializer


router = DefaultRouter()
router.register(r"", PatientDashboardViewSet, basename="patient")

urlpatterns = [
    # Link de cadastro: rotas públicas (token no corpo, nunca na URL).
    path(
        "registration/public/context/",
        PatientRegistrationPublicContextView.as_view(),
        name="patient-registration-public-context",
    ),
    path(
        "registration/public/submit/",
        PatientRegistrationPublicSubmitView.as_view(),
        name="patient-registration-public-submit",
    ),
    path(
        "<int:pk>/reminders/",
        PatientReminderView.as_view(),
        name="patient-reminders",
    ),
    path("", include(router.urls)),
]
