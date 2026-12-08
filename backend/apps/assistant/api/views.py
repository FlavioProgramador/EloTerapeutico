import json

from django.conf import settings
from django.http import StreamingHttpResponse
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
from apps.assistant.services.briefing import build_briefing
from apps.assistant.services.context import available_sources
from apps.assistant.services.conversations import (
    conversation_detail,
    conversations_for,
    list_conversations,
    prepare_turn,
    run_turn,
    send_message,
    update_action,
)
from apps.assistant.services.providers import (
    AssistantProviderError,
    AssistantUnavailable,
    provider_config,
)
from apps.assistant.services.usage import track
from apps.assistant.services.usage_report import build_usage_report
from apps.assistant.services.weekly import build_weekly_summary
from apps.core.public_errors import public_message
from apps.organizations.permissions import has_capability
from apps.organizations.services.tenant_context import ensure_request_organization


def _tenant(request):
    """Clínica e vínculo ativos; a Lia funciona mesmo sem clínica (sem dados)."""

    organization, membership = ensure_request_organization(request=request, required=False)
    return organization, membership


def _may_use(request) -> bool:
    """Sem clínica ainda (cadastro recente) a Lia responde, mas não consulta dado nenhum."""

    organization, membership = _tenant(request)
    return organization is None or has_capability(membership, "assistant.use")


class CanUseAssistant(IsAuthenticated):
    message = "Seu papel nesta clínica não inclui a Lia."

    def has_permission(self, request, view) -> bool:
        return super().has_permission(request, view) and _may_use(request)


class AssistantStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _, membership = _tenant(request)
        may_use = _may_use(request)
        data = status_for(request.user)
        return Response(
            {
                **data,
                "allowed": data["allowed"] and may_use,
                "role_allowed": may_use,
                "sources": available_sources(membership) if may_use else [],
                "streaming": bool(getattr(settings, "ASSISTANT_STREAMING", True)),
                "tools": bool(getattr(settings, "ASSISTANT_TOOLS_ENABLED", True)),
            }
        )


def _rate() -> str:
    return getattr(settings, "ASSISTANT_RATE_LIMIT", "30/h")


@method_decorator(
    ratelimit(key="user", rate=lambda group, request: _rate(), method="POST", block=False),
    name="post",
)
class AssistantChatView(APIView):
    """Gera um rascunho. Com ``message`` a conversa é salva no histórico
    (criptografada); com ``messages`` (formato antigo) nada é salvo."""

    permission_classes = [CanUseAssistant]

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
        organization, membership = _tenant(request)
        try:
            if isinstance(request.data.get("message"), str):
                sources = request.data.get("sources")
                with track(user=request.user, organization=organization):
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
                with track(user=request.user, organization=organization):
                    result = reply(task_key=task, messages=messages)
        except AssistantInputError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except AssistantUnavailable as exc:
            return Response(
                {"detail": public_message(exc), "code": "ASSISTANT_NOT_CONFIGURED"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except AssistantProviderError as exc:
            return Response(
                {"detail": public_message(exc)},
                status=(
                    status.HTTP_429_TOO_MANY_REQUESTS
                    if exc.rate_limited
                    else status.HTTP_502_BAD_GATEWAY
                ),
            )
        return Response(result)


class AssistantConversationListView(APIView):
    permission_classes = [CanUseAssistant]

    def get(self, request):
        organization, _ = _tenant(request)
        query = str(request.query_params.get("q") or "")[:120]
        return Response(list_conversations(user=request.user, organization=organization, query=query))


class AssistantConversationDetailView(APIView):
    permission_classes = [CanUseAssistant]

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


def _blocked(request):
    """Mesmas barreiras do chat: limite de uso e plano com IA."""

    if getattr(request, "limited", False):
        return Response(
            {"detail": "Você usou a Lia muitas vezes seguidas. Tente em alguns minutos."},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    if not plan_allows(request.user):
        return Response(
            {"detail": "A Lia faz parte dos planos com IA.", "code": "ASSISTANT_PLAN_REQUIRED"},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"


@method_decorator(
    ratelimit(key="user", rate=lambda group, request: _rate(), method="POST", block=False),
    name="post",
)
class AssistantStreamView(APIView):
    """A mesma conversa do chat, com a resposta chegando em pedaços
    (Server-Sent Events): status das consultas, texto, nomes e o fim."""

    permission_classes = [CanUseAssistant]

    def post(self, request):
        blocked = _blocked(request)
        if blocked is not None:
            return blocked
        if provider_config() is None:
            return Response(
                {"detail": "A Lia ainda não foi ativada neste ambiente.", "code": "ASSISTANT_NOT_CONFIGURED"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        organization, membership = _tenant(request)
        sources = request.data.get("sources")
        try:
            turn = prepare_turn(
                user=request.user,
                organization=organization,
                membership=membership,
                task_key=str(request.data.get("task") or "livre"),
                message=str(request.data.get("message") or ""),
                conversation_id=request.data.get("conversation_id") or None,
                sources=sources if isinstance(sources, list) else [],
            )
        except AssistantInputError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_400_BAD_REQUEST)

        streaming = bool(getattr(settings, "ASSISTANT_STREAMING", True))

        def events():
            yield ": ok\n\n"
            try:
                with track(user=request.user, organization=organization):
                    for event in run_turn(turn, streaming=streaming):
                        yield _sse(event)
            except AssistantUnavailable as exc:
                yield _sse({"type": "error", "detail": public_message(exc), "status": 503})
            except AssistantProviderError as exc:
                yield _sse({"type": "error", "detail": public_message(exc), "status": 429 if exc.rate_limited else 502})

        response = StreamingHttpResponse(events(), content_type="text/event-stream; charset=utf-8")
        response["Cache-Control"] = "no-cache"
        response["X-Accel-Buffering"] = "no"
        return response


class AssistantBriefingView(APIView):
    """Resumo do dia e alertas (sem IA)."""

    permission_classes = [CanUseAssistant]

    def get(self, request):
        organization, membership = _tenant(request)
        return Response(build_briefing(user=request.user, organization=organization, membership=membership))


class AssistantUsageView(APIView):
    """Painel de uso: o próprio uso e, para dono e admin, o da clínica."""

    permission_classes = [CanUseAssistant]

    def get(self, request):
        organization, membership = _tenant(request)
        days = request.query_params.get("days", "30")
        return Response(
            build_usage_report(
                user=request.user,
                organization=organization,
                membership=membership,
                days=int(days) if str(days).isdigit() else 30,
            )
        )


class AssistantWeeklyView(APIView):
    """Resumo da última semana completa (sem IA)."""

    permission_classes = [CanUseAssistant]

    def get(self, request):
        organization, membership = _tenant(request)
        return Response(build_weekly_summary(user=request.user, organization=organization, membership=membership))


class AssistantActionView(APIView):
    """Registra o desfecho de uma proposta (confirmada, descartada, falhou).
    A ação em si foi feita pela rota da tela, com as permissões dela."""

    permission_classes = [CanUseAssistant]

    def post(self, request, conversation_id, message_id, action_id):
        organization, _ = _tenant(request)
        try:
            result = update_action(
                user=request.user,
                organization=organization,
                conversation_id=conversation_id,
                message_id=message_id,
                action_id=str(action_id)[:32],
                status=str(request.data.get("status") or ""),
                result=request.data.get("result") if isinstance(request.data.get("result"), dict) else None,
            )
        except AssistantInputError as exc:
            return Response({"detail": public_message(exc)}, status=status.HTTP_400_BAD_REQUEST)
        if result is None:
            return Response({"detail": "Proposta não encontrada."}, status=status.HTTP_404_NOT_FOUND)
        return Response(result)
