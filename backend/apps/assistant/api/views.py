from django.conf import settings
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.assistant.services.assistant import (
    AssistantInputError,
    plan_allows,
    reply,
    status_for,
)
from apps.assistant.services.providers import AssistantProviderError, AssistantUnavailable


class AssistantStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(status_for(request.user))


def _rate() -> str:
    return getattr(settings, "ASSISTANT_RATE_LIMIT", "30/h")


@method_decorator(
    ratelimit(key="user", rate=lambda group, request: _rate(), method="POST", block=False),
    name="post",
)
class AssistantChatView(APIView):
    """Gera um rascunho. Nada da conversa é salvo no banco nem nos logs."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if getattr(request, "limited", False):
            return Response(
                {"detail": "Você usou a Lia muitas vezes seguidas. Tente em alguns minutos."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        if not plan_allows(request.user):
            return Response(
                {
                    "detail": "A Lia faz parte dos planos com IA.",
                    "code": "ASSISTANT_PLAN_REQUIRED",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        messages = request.data.get("messages")
        if not isinstance(messages, list):
            return Response(
                {"detail": "Escreva o que você precisa."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            result = reply(task_key=str(request.data.get("task") or "livre"), messages=messages)
        except AssistantInputError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except AssistantUnavailable as exc:
            return Response(
                {"detail": str(exc), "code": "ASSISTANT_NOT_CONFIGURED"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except AssistantProviderError as exc:
            return Response(
                {"detail": str(exc)},
                status=(
                    status.HTTP_429_TOO_MANY_REQUESTS
                    if exc.rate_limited
                    else status.HTTP_502_BAD_GATEWAY
                ),
            )
        return Response(result)
