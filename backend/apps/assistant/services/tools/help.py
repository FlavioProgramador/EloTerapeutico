"""Ferramenta de ajuda: como usar o sistema."""

from __future__ import annotations

from ..help import search_help
from .base import ToolContext


def ajuda_sistema(ctx: ToolContext, args: dict) -> str:
    return search_help(str(args.get("pergunta") or ""))
