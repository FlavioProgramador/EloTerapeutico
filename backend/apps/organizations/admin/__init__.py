"""Django Unfold para organizações, membros, convites e configurações."""

from django import forms
from django.contrib import admin
from django.core.exceptions import ValidationError
from django.utils import timezone
from unfold.admin import ModelAdmin

from apps.organizations.models import (
    Organization,
    OrganizationClosureRequest,
    OrganizationInvitation,
    OrganizationMembership,
    OrganizationSettings,
    ProfessionalProfile,
)


@admin.register(Organization)
class OrganizationAdmin(ModelAdmin):
    list_display = ("name", "organization_type", "status", "onboarding_status", "created_at")
    list_filter = ("organization_type", "status", "onboarding_status")
    search_fields = ("name", "slug", "email")
    readonly_fields = ("id", "slug", "created_at", "updated_at", "onboarding_completed_at")


@admin.register(OrganizationMembership)
class OrganizationMembershipAdmin(ModelAdmin):
    list_display = ("organization", "user", "role", "status", "is_default")
    list_filter = ("role", "status", "is_default")
    search_fields = ("organization__name", "user__full_name", "user__email")
    autocomplete_fields = ("organization", "user", "invited_by")
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(OrganizationInvitation)
class OrganizationInvitationAdmin(ModelAdmin):
    list_display = ("organization", "email", "role", "status", "expires_at")
    list_filter = ("role", "status")
    search_fields = ("organization__name", "email")
    exclude = ("token_hash",)
    readonly_fields = ("id", "accepted_at", "revoked_at", "created_at", "updated_at")


@admin.register(ProfessionalProfile)
class ProfessionalProfileAdmin(ModelAdmin):
    list_display = ("membership", "display_name", "professional_title", "is_public")
    list_filter = ("is_public", "accepts_online", "accepts_in_person")
    search_fields = ("display_name", "membership__user__email", "council_number")


@admin.register(OrganizationSettings)
class OrganizationSettingsAdmin(ModelAdmin):
    list_display = ("organization", "default_timezone", "default_currency", "allow_online_booking")
    search_fields = ("organization__name",)


class ClosureForm(forms.ModelForm):
    def clean_status(self):
        status = self.cleaned_data["status"]
        current = OrganizationClosureRequest.objects.get(pk=self.instance.pk)
        if status == current.status:
            return status
        if current.status != OrganizationClosureRequest.Status.PENDING:
            raise ValidationError("Este pedido já foi resolvido.")
        if status == OrganizationClosureRequest.Status.COMPLETED and timezone.now() < current.effective_at:
            raise ValidationError("O prazo de desistência ainda não terminou.")
        if status == OrganizationClosureRequest.Status.CANCELED:
            # Desistir também retoma a renovação: só pelo fluxo do proprietário.
            raise ValidationError("A desistência é feita pelo proprietário, em Configurações.")
        return status


@admin.register(OrganizationClosureRequest)
class OrganizationClosureRequestAdmin(ModelAdmin):
    """Concluir é manual: nada é apagado e os prontuários seguem o prazo legal de guarda."""

    form = ClosureForm
    list_display = ("id", "organization", "status", "requested_at", "effective_at")
    list_filter = ("status",)
    search_fields = ("organization__name",)
    list_select_related = ("organization",)
    readonly_fields = (
        "organization",
        "requested_by",
        "reason",
        "requested_at",
        "effective_at",
        "renewal_canceled",
        "resolved_at",
    )
    fields = (*readonly_fields, "status", "resolution_note")

    def save_model(self, request, obj, form, change):
        if "status" in form.changed_data:
            obj.resolved_at = timezone.now()
        super().save_model(request, obj, form, change)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
