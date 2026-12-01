"""Suporte: conteúdo único com a Lia, ideias moderadas e anônimas, um voto por pessoa. Dados fictícios."""

from __future__ import annotations

import json

import pytest
from django.contrib import admin
from django.core.cache import cache
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from apps.assistant.services.help import search_help
from apps.communications.tests.test_system_notifications import client_for, make_organization, make_user
from apps.support.content import ARTICLES, CATEGORIES, NEWS
from apps.support.models import Idea, IdeaVote
from apps.support.services import MAX_PENDING, find_articles, fold, has_personal_data

pytestmark = pytest.mark.django_db

URL = "/api/v1/support/"
IDEA = {"title": "Agenda por sala", "body": "Ver a semana inteira separada por sala.", "area": "agenda"}


@pytest.fixture(autouse=True)
def _clean_rate_limit():
    cache.clear()


def person(slug):
    user = make_user(f"{slug}.suporte@example.test", f"Pessoa {slug.title()}")
    organization = make_organization(user, f"clinica-{slug}-suporte")
    return user, organization, client_for(user, organization)


@pytest.fixture
def ana():
    return person("ana")


@pytest.fixture
def bia():
    return person("bia")


def published(author=None, **extra):
    data = {**IDEA, "status": "received", "author": author, **extra}
    return Idea.objects.create(**data)


def ideas(api, **params):
    return api.get(f"{URL}ideas/", params).json()


def test_content_is_consistent():
    slugs = {category.slug for category in CATEGORIES}
    names = [article.slug for article in ARTICLES]
    assert len(names) == len(set(names))
    assert {article.category for article in ARTICLES} == slugs
    for article in ARTICLES:
        assert article.href.startswith(("/dashboard", "/suporte")), article.slug
        assert all(keyword == fold(keyword) for keyword in article.keywords), article.slug
        assert not has_personal_data(article.plain), article.slug
    assert len({item.slug for item in NEWS}) == len(NEWS)
    assert [item.published_on for item in NEWS] == sorted((item.published_on for item in NEWS), reverse=True)
    assert {item.article for item in NEWS} - {""} <= set(names)


@pytest.mark.parametrize("article", ARTICLES, ids=lambda article: article.slug)
def test_every_article_is_found_by_its_own_title(article):
    assert article in find_articles(article.title, limit=5), article.title


def test_lia_reads_the_same_articles():
    assert "Configurações, Feriados" in search_help("como cadastro um feriado?")
    assert "1) Em Configurações, Nota fiscal" in search_help("onde registro a nota fiscal?")
    assert "Não achei" in search_help("xyz qualquer coisa")


@pytest.mark.parametrize("path", ["help/", "news/", "ideas/"])
def test_login_is_required(path):
    assert APIClient().get(URL + path).status_code in {401, 403}


def test_help_and_news(ana, settings):
    settings.SUPPORT_WHATSAPP = ""
    data = ana[2].get(f"{URL}help/").json()
    assert len(data["articles"]) == len(ARTICLES)
    assert data["contact"] == {"email": settings.SUPPORT_EMAIL, "whatsapp": ""}
    news = ana[2].get(f"{URL}news/").json()["news"]
    assert news[0]["published_on"] == NEWS[0].published_on.isoformat()


def test_idea_waits_for_moderation(ana, bia):
    response = ana[2].post(f"{URL}ideas/", IDEA, format="json")
    assert response.status_code == 201, response.content
    assert response.json()["status"] == "pending"
    assert ideas(bia[2], status="all") | {"areas": []} == {"ideas": [], "has_more": False, "mine": [], "areas": []}
    mine = ideas(ana[2])
    assert mine["ideas"] == [] and [row["title"] for row in mine["mine"]] == [IDEA["title"]]
    idea = Idea.objects.get()
    assert bia[2].post(f"{URL}ideas/{idea.pk}/vote/").status_code == 404
    Idea.objects.update(status="received")
    row = ideas(bia[2])["ideas"][0]
    # Quem envia já vota na própria ideia.
    assert (row["votes"], row["voted"], row["can_vote"]) == (1, False, True)


def test_author_and_clinic_never_leave_the_api(ana, bia):
    user, organization, api = ana
    published(user, reply="Estamos avaliando.")
    raw = json.dumps(ideas(bia[2]))
    for secret in (user.email, user.full_name, organization.name, str(organization.pk)):
        assert secret not in raw
    assert set(ideas(bia[2])["ideas"][0]) == {
        "id", "title", "body", "area", "area_label", "status", "status_label",
        "reply", "votes", "voted", "can_vote", "created_on",
    }  # fmt: skip
    assert len(ideas(bia[2])["ideas"][0]["created_on"]) == 10


@pytest.mark.parametrize("extra", [{"status": "done"}, {"author": 1}, {"reply": "x"}])
def test_author_does_not_choose_protected_fields(ana, extra):
    ana[2].post(f"{URL}ideas/", {**IDEA, **extra}, format="json")
    idea = Idea.objects.get()
    assert (idea.status, idea.author_id, idea.reply) == ("pending", ana[0].pk, "")


@pytest.mark.parametrize(
    "text",
    [
        "O paciente 529.982.247-25 pediu",
        "O paciente 52998224725 pediu",
        "Ligar para (11) 91234-5678 depois",
        "Ligar para 11 3456-7890 depois",
        "Ligar para +55 11912345678 depois",
        "Responder em fulano@example.test por favor",
    ],
)
@pytest.mark.parametrize("field", ["title", "body"])
def test_personal_data_is_refused(ana, field, text):
    response = ana[2].post(f"{URL}ideas/", {**IDEA, field: text}, format="json")
    assert response.status_code == 400
    assert field in response.json()["error"]["details"]
    assert not Idea.objects.exists()


@pytest.mark.parametrize("text", ["Sessões de 50 em 50 minutos em 2026", "Valor de R$ 1.234,56 por mês", "Das 08:00 às 18:30, 2ª a 6ª"])
def test_ordinary_numbers_are_accepted(text):
    assert not has_personal_data(text)


@pytest.mark.parametrize(
    "extra", [{"title": "abc"}, {"title": "x" * 101}, {"body": "curto"}, {"body": "x" * 1001}, {"area": "nada"}, {"title": " " * 8}]
)
def test_invalid_ideas(ana, extra):
    assert ana[2].post(f"{URL}ideas/", {**IDEA, **extra}, format="json").status_code == 400


def test_pending_limit(ana):
    for number in range(MAX_PENDING):
        assert ana[2].post(f"{URL}ideas/", {**IDEA, "title": f"Ideia {number}"}, format="json").status_code == 201
    assert ana[2].post(f"{URL}ideas/", IDEA, format="json").status_code == 400
    Idea.objects.update(status="received")
    assert ana[2].post(f"{URL}ideas/", IDEA, format="json").status_code == 201


def test_one_vote_per_person(ana, bia):
    idea = published()
    url = f"{URL}ideas/{idea.pk}/vote/"
    for _ in range(2):
        assert ana[2].post(url).json()["votes"] == 1
    assert bia[2].post(url).json()["votes"] == 2
    with pytest.raises(IntegrityError), transaction.atomic():
        IdeaVote.objects.create(idea=idea, user=ana[0])
    for _ in range(2):
        row = ana[2].delete(url).json()
        assert (row["votes"], row["voted"]) == (1, False)


@pytest.mark.parametrize("status", ["done", "declined"])
def test_closed_ideas_keep_their_votes(ana, status):
    idea = published(status=status)
    IdeaVote.objects.create(idea=idea, user=ana[0])
    url = f"{URL}ideas/{idea.pk}/vote/"
    assert ana[2].post(url).status_code == 400
    assert ana[2].delete(url).status_code == 400
    assert idea.votes.count() == 1


@pytest.mark.parametrize("status", ["pending", "rejected"])
def test_hidden_ideas(ana, bia, status):
    idea = published(ana[0], status=status)
    assert ideas(bia[2], status="all")["ideas"] == []
    assert bia[2].get(f"{URL}ideas/", {"status": status}).status_code == 400
    assert bia[2].post(f"{URL}ideas/{idea.pk}/vote/").status_code == 404
    assert [row["status"] for row in ideas(ana[2])["mine"]] == [status]


def test_filters_order_search_and_pages(ana, bia):
    first = published(title="Integração com calendário")
    second = published(title="Relatório por sala", status="planned")
    published(title="Entregue antes", status="done")
    IdeaVote.objects.create(idea=first, user=bia[0])
    api = ana[2]
    assert [row["id"] for row in ideas(api)["ideas"]] == [first.pk, second.pk]
    assert [row["id"] for row in ideas(api, order="recent")["ideas"]] == [second.pk, first.pk]
    assert [row["title"] for row in ideas(api, status="done")["ideas"]] == ["Entregue antes"]
    assert [row["id"] for row in ideas(api, search="sala relat")["ideas"]] == [second.pk]
    Idea.objects.bulk_create(Idea(**{**IDEA, "title": f"Lote {n}"}, status="received") for n in range(20))
    page = ideas(api)
    assert len(page["ideas"]) == 20 and page["has_more"]
    assert len(ideas(api, page=2)["ideas"]) == 2
    seen = {row["id"] for number in (1, 2) for row in ideas(api, page=number)["ideas"]}
    assert len(seen) == 22


def test_author_withdraws_only_own_unpublished_idea(ana, bia):
    idea = published(ana[0], status="pending")
    assert bia[2].delete(f"{URL}ideas/{idea.pk}/").status_code == 404
    Idea.objects.update(status="received")
    assert ana[2].delete(f"{URL}ideas/{idea.pk}/").status_code == 404
    Idea.objects.update(status="pending")
    assert ana[2].delete(f"{URL}ideas/{idea.pk}/").status_code == 204
    assert not Idea.objects.exists()


def test_idea_survives_the_author(ana, bia):
    idea = published(ana[0])
    Idea.objects.filter(pk=idea.pk).update(author=None)
    assert ideas(bia[2])["ideas"][0]["id"] == idea.pk


def test_admin_moderates_only_pending(ana, rf):
    pending, done = published(status="pending"), published(status="done")
    model_admin = admin.site._registry[Idea]
    model_admin.message_user = lambda *args, **kwargs: None
    try:
        model_admin.publish(rf.get("/"), Idea.objects.all())
    finally:
        del model_admin.message_user
    pending.refresh_from_db()
    done.refresh_from_db()
    assert (pending.status, done.status) == ("received", "done")
    assert "author" in model_admin.readonly_fields
