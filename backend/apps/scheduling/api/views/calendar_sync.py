"""Calendários externos: configuração do terapeuta e o feed .ics público (link secreto)."""

from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.scheduling.api.v1.permissions import SchedulingAccessPermission
from apps.scheduling.models import CalendarSync
from apps.scheduling.services.calendar_sync import (
    disable_feed,
    disable_import,
    enable_feed,
    import_busy,
    render_feed,
    set_import_url,
    sync_by_feed_token,
    sync_for,
)
from apps.scheduling.services.online_booking import can_offer_booking

FEED_REQUESTS_PER_HOUR = 120


def _feed_url(request, sync: CalendarSync) -> str:
    base = str(getattr(settings, "BACKEND_PUBLIC_URL", "") or "").rstrip("/") or request.build_absolute_uri("/").rstrip("/")
    return f"{base}/api/v1/public/calendar/{sync.feed_token}.ics"


def _payload(request, sync: CalendarSync) -> dict[str, object]:
    return {
        "feed_enabled": sync.feed_enabled,
        "feed_url": _feed_url(request, sync) if sync.feed_enabled and sync.feed_token else "",
        "feed_last_access_at": sync.feed_last_access_at,
        "import_enabled": sync.import_enabled,
        "import_host": sync.import_host,
        "last_import_at": sync.last_import_at,
        "last_import_ok": sync.last_import_ok,
        "last_import_error": sync.last_import_error,
        "busy_blocks": sync.busy_blocks.filter(end_time__gte=timezone.now()).count() if sync.pk else 0,
    }


class _ActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(
        choices=["enable_feed", "rotate_feed", "disable_feed", "set_import", "sync_import", "disable_import"]
    )
    url = serializers.CharField(max_length=1000, required=False, allow_blank=True)


class CalendarSyncView(APIView):
    permission_classes = [SchedulingAccessPermission]

    def _sync(self, request) -> CalendarSync:
        if not can_offer_booking(organization=request.organization, user=request.user):
            raise PermissionDenied("A integração de calendário é para quem atende.")
        return sync_for(organization=request.organization, therapist=request.user)

    def get(self, request):
        return Response(_payload(request, self._sync(request)))

    def post(self, request):
        sync = self._sync(request)
        serializer = _ActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        try:
            if action == "enable_feed":
                enable_feed(sync)
            elif action == "rotate_feed":
                enable_feed(sync, rotate=True)
            elif action == "disable_feed":
                disable_feed(sync)
            elif action == "set_import":
                set_import_url(sync, serializer.validated_data.get("url", ""))
                import_busy(sync)
            elif action == "sync_import":
                if not sync.import_enabled:
                    raise ValidationError({"detail": "Conecte primeiro a sua agenda pessoal."})
                import_busy(sync)
            elif action == "disable_import":
                disable_import(sync)
        except DjangoValidationError as exc:
            raise ValidationError(exc.message_dict if hasattr(exc, "message_dict") else {"detail": exc.messages}) from exc
        sync.refresh_from_db()
        return Response(_payload(request, sync))


class PublicCalendarFeedView(APIView):
    """Feed .ics assinado pelo Google Agenda/Outlook. Sem sessão: o link secreto é a credencial."""

    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get(self, request, token):
        sync = sync_by_feed_token(token)
        if sync is None:
            return HttpResponse("Calendário não encontrado.", status=404, content_type="text/plain; charset=utf-8")
        key = f"calendar-feed:{sync.pk}"
        hits = cache.get_or_set(key, 0, timeout=3600)
        if hits >= FEED_REQUESTS_PER_HOUR:
            return HttpResponse("Muitas requisições.", status=429, content_type="text/plain; charset=utf-8")
        try:
            cache.incr(key)
        except ValueError:
            cache.set(key, 1, timeout=3600)
        now = timezone.now()
        if sync.feed_last_access_at is None or now - sync.feed_last_access_at > timedelta(minutes=30):
            CalendarSync.objects.filter(pk=sync.pk).update(feed_last_access_at=now)
        response = HttpResponse(render_feed(sync, now=now), content_type="text/calendar; charset=utf-8")
        response["Content-Disposition"] = 'inline; filename="elo-agenda.ics"'
        response["Cache-Control"] = "private, max-age=900"
        response["Referrer-Policy"] = "no-referrer"
        return response
