"""Casos de uso do suporte: busca na ajuda, ideias e votos."""

from __future__ import annotations

import re
import unicodedata

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Exists, OuterRef, Q, QuerySet

from apps.users.models import User

from .content import ARTICLES, Article
from .models import Idea, IdeaVote

MAX_PENDING = 5

# Formatos de dado pessoal que não têm por que estar numa ideia.
_PERSONAL = (
    re.compile(r"(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)"),  # CPF ou celular com DDD
    re.compile(r"(?<!\d)(?:\+?55\s?)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}(?!\d)"),  # telefone
    re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]{2,}"),  # e-mail
)


def fold(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text or "")
    return "".join(char for char in normalized if not unicodedata.combining(char)).lower()


def find_articles(question: str, limit: int = 3) -> list[Article]:
    """Busca por palavras, sem IA. Expressões valem mais que palavras soltas."""

    query = fold(question)
    scored = []
    for article in ARTICLES:
        score = sum(3 if " " in keyword else 1 for keyword in article.keywords if keyword in query)
        if score:
            scored.append((score, article))
    scored.sort(key=lambda item: -item[0])
    return [article for _, article in scored[:limit]]


def _with_votes(user: User) -> QuerySet[Idea]:
    return Idea.objects.annotate(
        vote_count=Count("votes"),
        voted=Exists(IdeaVote.objects.filter(idea=OuterRef("pk"), user=user)),
    )


def public_ideas(*, user: User, status: str = "open", order: str = "votes", search: str = "") -> QuerySet[Idea]:
    rows = _with_votes(user)
    if status == "open":
        rows = rows.filter(status__in=Idea.OPEN)
    elif status == "all":
        rows = rows.filter(status__in=Idea.PUBLIC)
    else:
        rows = rows.filter(status=status, status__in=Idea.PUBLIC)
    for word in search.split()[:6]:
        rows = rows.filter(Q(title__icontains=word) | Q(body__icontains=word))
    if order == "recent":
        return rows.order_by("-created_at", "-pk")
    return rows.order_by("-vote_count", "-created_at", "-pk")


def own_pending(user: User) -> QuerySet[Idea]:
    """O que a pessoa enviou e ainda não está público (ou não foi publicado)."""

    return _with_votes(user).filter(author=user, status__in=[Idea.Status.PENDING, Idea.Status.REJECTED])


def has_personal_data(text: str) -> bool:
    return any(pattern.search(text) for pattern in _PERSONAL)


@transaction.atomic
def submit_idea(*, author: User, title: str, body: str, area: str) -> Idea:
    for field, value in (("title", title), ("body", body)):
        if has_personal_data(value):
            raise ValidationError({field: "Retire CPF, telefone ou e-mail. A ideia fica visível para outras pessoas."})
    # A linha da pessoa travada impede passar do limite com envios simultâneos.
    User.objects.select_for_update().get(pk=author.pk)
    if Idea.objects.filter(author=author, status=Idea.Status.PENDING).count() >= MAX_PENDING:
        raise ValidationError(f"Você já tem {MAX_PENDING} ideias em revisão. Espere a resposta para enviar outra.")
    idea = Idea.objects.create(author=author, title=title, body=body, area=area)
    IdeaVote.objects.create(idea=idea, user=author)
    return idea


def vote(*, user: User, idea: Idea) -> None:
    if idea.status not in Idea.OPEN:
        raise ValidationError("Esta ideia não recebe mais votos.")
    IdeaVote.objects.get_or_create(idea=idea, user=user)


def unvote(*, user: User, idea: Idea) -> None:
    if idea.status not in Idea.OPEN:
        raise ValidationError("Esta ideia não recebe mais votos.")
    IdeaVote.objects.filter(idea=idea, user=user).delete()


def withdraw(*, user: User, idea_id: int) -> bool:
    """A pessoa retira a própria ideia enquanto ela não foi publicada."""

    deleted, _ = Idea.objects.filter(
        pk=idea_id, author=user, status__in=[Idea.Status.PENDING, Idea.Status.REJECTED]
    ).delete()
    return bool(deleted)
