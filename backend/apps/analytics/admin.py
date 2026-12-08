from django.contrib import admin
from unfold.admin import ModelAdmin

from .models import SiteMetric
from .selectors import summary


@admin.register(SiteMetric)
class SiteMetricAdmin(ModelAdmin):
    """Só leitura: os números vêm das páginas públicas."""

    list_display = ["day", "path", "event", "source", "device", "count"]
    list_filter = ["event", "device", "path"]
    date_hierarchy = "day"
    search_fields = ["path", "source"]
    change_list_template = "admin/analytics/sitemetric/change_list.html"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser

    def changelist_view(self, request, extra_context=None):
        extra_context = {**(extra_context or {}), "site_summary": summary()}
        return super().changelist_view(request, extra_context=extra_context)
