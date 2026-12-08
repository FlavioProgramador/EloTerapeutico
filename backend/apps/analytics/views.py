"""Recebe eventos das páginas públicas. Sempre responde 204, sem detalhes."""

from __future__ import annotations

import json

from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.ratelimit import client_ip_key

from .models import SiteMetric
from .services import device_of, is_bot, normalize_path, record, source_of

MAX_BODY = 2048


@method_decorator(ratelimit(key=client_ip_key, rate="120/m", block=True, method="POST"), name="post")
class SiteEventView(APIView):
    """`POST {event, path, referrer?, internal?, utm_source?, width?}` → 204.

    Público e sem cookie. Eventos inválidos, robôs e páginas fora da lista são
    ignorados em silêncio. O IP só passa pelo limite de pedidos e não é gravado.
    """

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        no_content = Response(status=204)
        if len(request.body or b"") > MAX_BODY or is_bot(request.META.get("HTTP_USER_AGENT", "")):
            return no_content
        try:
            data = json.loads(request.body or b"{}")
        except (ValueError, UnicodeDecodeError):
            return no_content
        if not isinstance(data, dict) or data.get("event") not in SiteMetric.Event.values:
            return no_content
        path = normalize_path(data.get("path"))
        if not path:
            return no_content
        record(
            event=data["event"],
            path=path,
            source=source_of(
                utm_source=data.get("utm_source"),
                referrer=data.get("referrer"),
                internal=data.get("internal", False),
            ),
            device=device_of(data.get("width")),
        )
        return no_content
