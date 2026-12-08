from django.urls import path

from apps.forms.views import (
    FormArchiveView,
    FormDetailView,
    FormDuplicateView,
    FormFromTemplateView,
    FormListCreateView,
    FormRestoreView,
    FormSubmissionDetailView,
    FormSubmissionListCreateView,
    FormSubmissionSubmitView,
    FormTemplateDetailView,
    FormTemplateListView,
)
from apps.forms.views.patient_forms import (
    PatientFormCancelView,
    PatientFormDetailView,
    PatientFormEmailView,
    PatientFormLinkView,
    PatientFormsView,
)
from apps.forms.views.responses import FormResponsesView, PatientFormReviewView
from apps.forms.views.scales import ApplyScaleView, PatientScaleHistoryView, ScaleDefinitionsView

urlpatterns = [
    path("", FormListCreateView.as_view(), name="forms-list"),
    path("<int:pk>/", FormDetailView.as_view(), name="forms-detail"),
    path("<int:pk>/duplicate/", FormDuplicateView.as_view(), name="forms-duplicate"),
    path("<int:pk>/archive/", FormArchiveView.as_view(), name="forms-archive"),
    path("<int:pk>/restore/", FormRestoreView.as_view(), name="forms-restore"),
    path(
        "<int:form_id>/submissions/",
        FormSubmissionListCreateView.as_view(),
        name="forms-submissions",
    ),
    path("<int:form_id>/responses/", FormResponsesView.as_view(), name="forms-responses"),
    path("patients/<int:patient_id>/", PatientFormsView.as_view(), name="patient-forms"),
    path(
        "patients/<int:patient_id>/<int:submission_id>/",
        PatientFormDetailView.as_view(),
        name="patient-form-detail",
    ),
    path(
        "patients/<int:patient_id>/<int:submission_id>/link/",
        PatientFormLinkView.as_view(),
        name="patient-form-link",
    ),
    path(
        "patients/<int:patient_id>/<int:submission_id>/email/",
        PatientFormEmailView.as_view(),
        name="patient-form-email",
    ),
    path(
        "patients/<int:patient_id>/<int:submission_id>/cancel/",
        PatientFormCancelView.as_view(),
        name="patient-form-cancel",
    ),
    path(
        "patients/<int:patient_id>/<int:submission_id>/review/",
        PatientFormReviewView.as_view(),
        name="patient-form-review",
    ),
    path("scales/", ScaleDefinitionsView.as_view(), name="form-scales"),
    path("scales/apply/", ApplyScaleView.as_view(), name="form-scale-apply"),
    path("scales/history/", PatientScaleHistoryView.as_view(), name="form-scale-history"),
    path("templates/", FormTemplateListView.as_view(), name="form-templates"),
    path("templates/<int:pk>/", FormTemplateDetailView.as_view(), name="form-template-detail"),
    path(
        "from-template/<int:template_id>/",
        FormFromTemplateView.as_view(),
        name="forms-from-template",
    ),
    path("submissions/<int:pk>/", FormSubmissionDetailView.as_view(), name="form-submission-detail"),
    path(
        "submissions/<int:pk>/submit/",
        FormSubmissionSubmitView.as_view(),
        name="form-submission-submit",
    ),
]
