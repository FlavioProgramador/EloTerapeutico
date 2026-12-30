from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    DocumentLibraryViewSet,
    DocumentTemplateViewSet,
    GeneratedDocumentViewSet,
    PlaceholderListView,
)
from .views.branding import DocumentBrandingLogoView, DocumentBrandingPreviewView, DocumentBrandingView
from .views.professional_signatures import MySignatureView

router = DefaultRouter()
router.register("templates", DocumentTemplateViewSet, basename="document-template")
router.register("library", DocumentLibraryViewSet, basename="document-library")
router.register("generated", GeneratedDocumentViewSet, basename="generated-document")

urlpatterns = [
    path("placeholders/", PlaceholderListView.as_view(), name="document-placeholders"),
    path("my-signature/", MySignatureView.as_view(), name="document-my-signature"),
    path("branding/", DocumentBrandingView.as_view(), name="document-branding"),
    path("branding/logo/", DocumentBrandingLogoView.as_view(), name="document-branding-logo"),
    path("branding/preview/", DocumentBrandingPreviewView.as_view(), name="document-branding-preview"),
    path("", include(router.urls)),
]
