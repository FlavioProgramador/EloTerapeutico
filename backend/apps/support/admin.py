"""Moderação das ideias. Revise o texto antes de publicar: ele fica visível para todos."""

from __future__ import annotations

from django.contrib import admin
from django.db.models import Count
from unfold.admin import ModelAdmin

from .models import Idea


@admin.register(Idea)
class IdeaAdmin(ModelAdmin):
    list_display = ["id", "title", "area", "status", "vote_count", "created_at"]
    list_filter = ["status", "area"]
    search_fields = ["title", "body"]
    readonly_fields = ["author", "vote_count", "created_at", "updated_at"]
    fields = ["title", "body", "area", "status", "reply", "author", "vote_count", "created_at", "updated_at"]
    list_select_related = ["author"]
    actions = ["publish", "reject"]

    def get_queryset(self, request):
        return super().get_queryset(request).annotate(_votes=Count("votes"))

    @admin.display(description="Votos", ordering="_votes")
    def vote_count(self, obj) -> int:
        return getattr(obj, "_votes", 0)

    @admin.action(description="Publicar como recebidas")
    def publish(self, request, queryset):
        updated = queryset.filter(status=Idea.Status.PENDING).update(status=Idea.Status.RECEIVED)
        self.message_user(request, f"{updated} ideia(s) publicada(s).")

    @admin.action(description="Não publicar")
    def reject(self, request, queryset):
        updated = queryset.filter(status=Idea.Status.PENDING).update(status=Idea.Status.REJECTED)
        self.message_user(request, f"{updated} ideia(s) não publicada(s).")

    def has_add_permission(self, request):
        return False
