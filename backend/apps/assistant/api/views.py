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
from apps.assistant.services.context import available_sources
from apps.assistant.services.conversations import (
    conversation_detail,
    conversations_for,
    list_conversations,
    send_message,
)
from apps.assistant.services.providers import AssistantProviderError, AssistantUnavailable
from apps.organizations.services.tenant_context import ensure_request_organization


def _tenant(request):
    """Clínica e vínculo ativos; a Lia funciona mesmo sem clínica (sem dados)."""

    organization, membership = ensure_request_organization(request=request, required=False)
    return organization, membership


class AssistantStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, membership = _tenant(request)
        return Response({**status_for(request.user), "sources": available_sources(membership)})


def _rate() -> str:
    return getattr(settings, "ASSISTANT_RATE_LIMIT", "30/h")


@method_decorator(
    ratelimit(key="user", rate=lambda group, request: _rate(), method="POST", block=False),
    name="post",
)
class AssistantChatView(APIView):
    """Gera um rascunho. Com ``message`` a conversa é salva no histórico
    (criptografada); com ``messages`` (formato antigo) nada é salvo."""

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
        task = str(request.data.get("task") or "livre")
        try:
            if isinstance(request.data.get("message"), str):
                organization, membership = _tenant(request)
                sources = request.data.get("sources")
                result = send_message(
                    user=request.user,
                    organization=organization,
                    membership=membership,
                    task_key=task,
                    message=request.data["message"],
                    conversation_id=request.data.get("conversation_id") or None,
                    sources=sources if isinstance(sources, list) else [],
                )
            else:
                messages = request.data.get("messages")
                if not isinstance(messages, list):
                    return Response(
                        {"detail": "Escreva o que você precisa."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                result = reply(task_key=task, messages=messages)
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


class AssistantConversationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        organization, _ = _tenant(request)
        query = str(request.query_params.get("q") or "")[:120]
        return Response(list_conversations(user=request.user, organization=organization, query=query))


class AssistantConversationDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, conversation_id):
        organization, membership = _tenant(request)
        detail = conversation_detail(
            user=request.user,
            organization=organization,
            membership=membership,
            conversation_id=conversation_id,
        )
        if detail is None:
            return Response({"detail": "Conversa não encontrada."}, status=status.HTTP_404_NOT_FOUND)
        return Response(detail)

    def patch(self, request, conversation_id):
        organization, _ = _tenant(request)
        conversation = conversations_for(user=request.user, organization=organization).filter(pk=conversation_id).first()
        if conversation is None:
            return Response({"detail": "Conversa não encontrada."}, status=status.HTTP_404_NOT_FOUND)
        title = " ".join(str(request.data.get("title") or "").split())[:120]
        if not title:
            return Response({"detail": "Dê um nome à conversa."}, status=status.HTTP_400_BAD_REQUEST)
        conversation.title = title
        conversation.save(update_fields=["title", "updated_at"])
        return Response({"id": str(conversation.pk), "title": title})

    def delete(self, request, conversation_id):
        organization, _ = _tenant(request)
        deleted, _ = (
            conversations_for(user=request.user, organization=organization).filter(pk=conversation_id).delete()
        )
        if not deleted:
            return Response({"detail": "Conversa não encontrada."}, status=status.HTTP_404_NOT_FOUND)
        return Response(status=status.HTTP_204_NO_CONTENT)
