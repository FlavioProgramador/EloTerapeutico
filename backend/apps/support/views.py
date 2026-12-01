"""API do suporte. O conteúdo é igual para todos; nada aqui pertence a uma clínica."""

from __future__ import annotations

from dataclasses import asdict
from typing import Any

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django_ratelimit.decorators import ratelimit
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from . import services
from .content import ARTICLES, CATEGORIES, NEWS
from .models import Idea

PAGE = 20


class IdeaInputSerializer(serializers.Serializer):
    title = serializers.CharField(min_length=5, max_length=100)
    body = serializers.CharField(min_length=10, max_length=1000)
    area = serializers.ChoiceField(choices=Idea.Area.choices)


class IdeaQuerySerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=["open", "all", *Idea.PUBLIC], required=False, default="open")
    order = serializers.ChoiceField(choices=["votes", "recent"], required=False, default="votes")
    search = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    page = serializers.IntegerField(min_value=1, max_value=500, required=False, default=1)


class IdeaSerializer(serializers.ModelSerializer):
    """Lista fechada de campos: autor e clínica não saem daqui."""

    status_label = serializers.CharField(source="get_status_display", read_only=True)
    area_label = serializers.CharField(source="get_area_display", read_only=True)
    votes = serializers.IntegerField(source="vote_count", read_only=True)
    voted = serializers.BooleanField(read_only=True)
    can_vote = serializers.SerializerMethodField()
    # Só o dia: a hora exata ajudaria a adivinhar quem enviou.
    created_on = serializers.DateTimeField(source="created_at", format="%Y-%m-%d", read_only=True)

    class Meta:
        model = Idea
        fields = [
            "id",
            "title",
            "body",
            "area",
            "area_label",
            "status",
            "status_label",
            "reply",
            "votes",
            "voted",
            "can_vote",
            "created_on",
        ]
        read_only_fields = fields

    def get_can_vote(self, obj: Idea) -> bool:
        return obj.status in Idea.OPEN


def _raise(exc: DjangoValidationError) -> ValidationError:
    if hasattr(exc, "error_dict"):
        return ValidationError(exc.message_dict)
    return ValidationError({"detail": exc.messages[0]})


@extend_schema(tags=["support"], responses=dict)
class HelpView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(
            {
                "categories": [asdict(category) for category in CATEGORIES],
                "articles": [asdict(article) for article in ARTICLES],
                "contact": {"email": settings.SUPPORT_EMAIL, "whatsapp": settings.SUPPORT_WHATSAPP},
            }
        )


@extend_schema(tags=["support"], responses=dict)
class NewsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({"news": [asdict(item) for item in NEWS]})


@extend_schema(tags=["support"], request=IdeaInputSerializer, responses=IdeaSerializer(many=True))
@method_decorator(ratelimit(key="user", rate="10/h", block=True, method="POST"), name="post")
class IdeasView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(parameters=[IdeaQuerySerializer])
    def get(self, request):
        query = IdeaQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        data: dict[str, Any] = dict(query.validated_data)
        page = data.pop("page")
        rows = services.public_ideas(user=request.user, **data)
        start = (page - 1) * PAGE
        chunk = list(rows[start : start + PAGE + 1])
        mine = services.own_pending(request.user) if page == 1 else []
        return Response(
            {
                "ideas": IdeaSerializer(chunk[:PAGE], many=True).data,
                "has_more": len(chunk) > PAGE,
                "mine": IdeaSerializer(mine, many=True).data,
                "areas": [{"value": value, "label": label} for value, label in Idea.Area.choices],
            }
        )

    def post(self, request):
        serializer = IdeaInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            idea = services.submit_idea(author=request.user, **serializer.validated_data)
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return Response({"id": idea.pk, "status": idea.status}, status=status.HTTP_201_CREATED)


@extend_schema(tags=["support"], request=None)
class IdeaView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk: int):
        if not services.withdraw(user=request.user, idea_id=pk):
            raise Http404
        return Response(status=status.HTTP_204_NO_CONTENT)


@extend_schema(tags=["support"], request=None)
@method_decorator(ratelimit(key="user", rate="60/m", block=True, method=["POST", "DELETE"]), name="dispatch")
class IdeaVoteView(APIView):
    permission_classes = [IsAuthenticated]

    def _apply(self, request, pk: int, action) -> Response:
        idea = get_object_or_404(Idea, pk=pk, status__in=Idea.PUBLIC)
        try:
            action(user=request.user, idea=idea)
        except DjangoValidationError as exc:
            raise _raise(exc) from exc
        return Response(IdeaSerializer(services.public_ideas(user=request.user, status="all").get(pk=pk)).data)

    def post(self, request, pk: int):
        return self._apply(request, pk, services.vote)

    def delete(self, request, pk: int):
        return self._apply(request, pk, services.unvote)
