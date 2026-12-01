"""Ajuda da Lia: responde "como faço...?" com os artigos da página de Suporte."""

from __future__ import annotations

from apps.support.content import ARTICLES
from apps.support.services import find_articles


def search_help(question: str) -> str:
    """No máximo três artigos, em texto corrido."""

    found = find_articles(question)
    if not found:
        names = "; ".join(article.title for article in ARTICLES)
        return (
            "Não achei esse assunto no guia. Diga com franqueza que não tem certeza e sugira procurar no menu "
            f"ou abrir Suporte. Assuntos do guia: {names}."
        )
    return "\n\n".join(f"{article.title}: {article.plain}" for article in found)
