"""Ferramentas da Lia: consultas sob demanda e propostas de ação.

Consultas leem dados com o mesmo recorte das telas (clínica, papel e
terapeuta) e devolvem texto com pacientes como ``[P1]``. Nada clínico entra:
prontuário, evoluções, respostas de formulário, texto de documentos e de
mensagens ficam de fora.

Ações nunca são executadas aqui. A ferramenta só monta uma *proposta*
(resumo + dados no formato da API da tela correspondente). O terapeuta vê o
cartão, pode ajustar e confirma; a tela então chama a rota de sempre, com as
permissões, validações e auditoria de sempre.

Organização: cada domínio tem seu módulo (``patients``, ``scheduling``,
``agenda_routine``, ``finances``, ``finance_routine``, ``communications``, ``forms``, ``documents``, ``help``).
``registry`` lista as ferramentas e as permissões; ``scope`` concentra os
filtros por clínica e terapeuta; ``parsing`` lê os argumentos do modelo;
``base`` tem os tipos comuns e a montagem das propostas.
"""

from .base import Tool, ToolContext, ToolError
from .parsing import _aware
from .registry import TOOLS, TOOLS_BY_NAME, run_tool, tools_for
from .scope import _appointments, _patients, _transactions

__all__ = [
    "TOOLS",
    "TOOLS_BY_NAME",
    "Tool",
    "ToolContext",
    "ToolError",
    "_appointments",
    "_aware",
    "_patients",
    "_transactions",
    "run_tool",
    "tools_for",
]
