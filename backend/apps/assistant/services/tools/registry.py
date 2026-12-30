"""Registro das ferramentas: o que a Lia pode chamar, com qual permissão.

Nome, descrição, parâmetros e ordem vão para o provedor de IA. ``source`` é a
fonte que a pessoa liga ou desliga na conversa; ``capability`` é a permissão
exigida, a mesma da tela correspondente.
"""

from __future__ import annotations

from ..context import available_sources
from .agenda_routine import (
    BLOCK_REASONS,
    MAX_OUTCOMES,
    OUTCOMES,
    horarios_livres,
    propor_bloqueio,
    propor_desfecho_sessoes,
    sessoes_sem_desfecho,
)
from .base import Tool, ToolContext, ToolError
from .communications import MESSAGE_CATEGORIES, propor_lembretes_pagamento, propor_mensagem
from .documents import (
    DOCUMENT_TYPES,
    documentos_pendentes,
    propor_documento,
    propor_envio_documento,
    propor_modelo_documento,
)
from .finance_routine import (
    MAX_CHARGES,
    PAYMENT_METHODS,
    propor_cobrancas_sessoes,
    propor_pagamento,
    sessoes_sem_cobranca,
)
from .finances import listar_cobrancas, propor_cobranca, resumo_financeiro
from .forms import (
    FORM_CATEGORIES,
    MAX_QUESTIONS,
    QUESTION_TYPES,
    formularios_pendentes,
    propor_formulario,
    propor_formulario_novo,
    propor_lembrete_formulario,
)
from .help import ajuda_sistema
from .patients import buscar_paciente, historico_paciente, pacientes_sem_retorno
from .scheduling import (
    comparecimento,
    listar_sessoes,
    propor_agendamento,
    propor_cancelamento,
    propor_remarcacao,
    resumo_semanal,
)

_PATIENT = {"type": "string", "description": "Marcador do paciente, por exemplo P3."}
_DATE = {"type": "string", "description": "Data no formato AAAA-MM-DD."}
_SESSION = {"type": "integer", "description": "Número (id) da sessão, como aparece em listar_sessoes."}
_PROFESSIONAL = {
    "type": "string",
    "description": "Nome do profissional, só se o terapeuta pedir a agenda de outra pessoa da equipe.",
}
TOOLS: tuple[Tool, ...] = (
    Tool(
        "buscar_paciente",
        "Procura pacientes pelo nome (ou parte dele) e devolve o marcador [Pn], situação e próxima sessão.",
        {"type": "object", "properties": {"nome": {"type": "string"}}, "required": ["nome"]},
        buscar_paciente,
        "pacientes",
        "patients.view",
        "Procurando paciente",
    ),
    Tool(
        "listar_sessoes",
        "Lista sessões da agenda num período (padrão: hoje até 7 dias). Mostra id, data, paciente e situação.",
        {
            "type": "object",
            "properties": {
                "de": _DATE,
                "ate": _DATE,
                "paciente": _PATIENT,
                "situacao": {
                    "type": "string",
                    "enum": ["scheduled", "confirmed", "completed", "missed", "cancelled", "rescheduled"],
                },
            },
        },
        listar_sessoes,
        "agenda",
        "scheduling.view",
        "Consultando a agenda",
    ),
    Tool(
        "comparecimento",
        "Conta sessões por situação e a taxa de comparecimento num período (padrão: últimos 90 dias).",
        {"type": "object", "properties": {"de": _DATE, "ate": _DATE, "paciente": _PATIENT}},
        comparecimento,
        "agenda",
        "scheduling.view",
        "Calculando o comparecimento",
    ),
    Tool(
        "resumo_semanal",
        "Números da última semana completa (segunda a domingo) comparados com a anterior: sessões realizadas, faltas, "
        "comparecimento, recebido, pacientes novos e formulários respondidos, mais o que ainda vem na semana atual.",
        {"type": "object", "properties": {}},
        resumo_semanal,
        "agenda",
        "scheduling.view",
        "Montando o resumo da semana",
    ),
    Tool(
        "sessoes_sem_desfecho",
        "Lista as sessões que já passaram e ainda não foram marcadas como realizada nem falta (últimos 30 dias), com id.",
        {"type": "object", "properties": {}},
        sessoes_sem_desfecho,
        "agenda",
        "scheduling.view",
        "Vendo sessões sem registro",
    ),
    Tool(
        "horarios_livres",
        "Mostra os horários livres da agenda (padrão: próximos 7 dias, até 14 por vez), já descontando expediente, "
        "feriados, bloqueios e sessões, e quem da lista de espera combina com eles. Use antes de sugerir um horário.",
        {
            "type": "object",
            "properties": {
                "de": _DATE,
                "ate": _DATE,
                "duracao_minutos": {"type": "integer"},
                "paciente": _PATIENT,
                "profissional": _PROFESSIONAL,
            },
        },
        horarios_livres,
        "agenda",
        "scheduling.view",
        "Procurando horários livres",
    ),
    Tool(
        "resumo_financeiro",
        "Recebido, despesas, a receber, a pagar e vencido num período (padrão: mês atual). Use várias vezes para comparar meses.",
        {"type": "object", "properties": {"de": _DATE, "ate": _DATE}},
        resumo_financeiro,
        "financeiro",
        "finances.view",
        "Somando o financeiro",
    ),
    Tool(
        "listar_cobrancas",
        "Lista cobranças de pacientes, com id: abertas, vencidas ou pagas (pagas usa o período de/ate).",
        {
            "type": "object",
            "properties": {
                "situacao": {"type": "string", "enum": ["abertas", "vencidas", "pagas"]},
                "paciente": _PATIENT,
                "de": _DATE,
                "ate": _DATE,
            },
        },
        listar_cobrancas,
        "financeiro",
        "finances.view",
        "Consultando cobranças",
    ),
    Tool(
        "sessoes_sem_cobranca",
        "Lista sessões já realizadas que ainda não têm cobrança, com id e valor (padrão: últimos 90 dias). "
        "Sessões de pacote não entram.",
        {"type": "object", "properties": {"de": _DATE, "ate": _DATE, "paciente": _PATIENT}},
        sessoes_sem_cobranca,
        "financeiro",
        "finances.view",
        "Procurando sessões sem cobrança",
    ),
    Tool(
        "historico_paciente",
        "Resumo administrativo de um paciente: sessões, próxima sessão, valores em aberto e formulários pendentes. Nunca inclui prontuário.",
        {"type": "object", "properties": {"paciente": _PATIENT}, "required": ["paciente"]},
        historico_paciente,
        "pacientes",
        "patients.view",
        "Reunindo o histórico do paciente",
    ),
    Tool(
        "pacientes_sem_retorno",
        "Pacientes ativos sem sessão há N dias (padrão 30) e sem nada marcado.",
        {"type": "object", "properties": {"dias": {"type": "integer"}}},
        pacientes_sem_retorno,
        "pacientes",
        "patients.view",
        "Procurando quem não voltou",
    ),
    Tool(
        "ajuda_sistema",
        "Explica como usar o Elo Terapêutico (onde fica cada função, passo a passo).",
        {"type": "object", "properties": {"pergunta": {"type": "string"}}, "required": ["pergunta"]},
        ajuda_sistema,
        None,
        None,
        "Consultando o guia do sistema",
    ),
    Tool(
        "formularios_pendentes",
        "Lista formulários enviados que o paciente ainda não respondeu: paciente, formulário, há quantos dias, "
        "se o link ainda vale e se há e-mail no cadastro. Também conta as respostas novas a revisar. Nunca mostra respostas.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "formulario": {"type": "string", "description": "Parte do nome do formulário, para filtrar."},
            },
        },
        formularios_pendentes,
        "formularios",
        "forms.view",
        "Vendo quem não respondeu",
    ),
    Tool(
        "propor_agendamento",
        "Propõe marcar uma sessão. Não marca: o terapeuta confirma no cartão.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "data": _DATE,
                "hora": {"type": "string", "description": "HH:MM"},
                "duracao_minutos": {"type": "integer"},
                "modalidade": {"type": "string", "enum": ["presencial", "online"]},
            },
            "required": ["paciente", "data", "hora"],
        },
        propor_agendamento,
        "agenda",
        "scheduling.manage",
        "Preparando o agendamento",
        is_action=True,
    ),
    Tool(
        "propor_remarcacao",
        "Propõe mudar uma sessão de horário, mantendo a duração. Não remarca: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {"sessao_id": _SESSION, "data": _DATE, "hora": {"type": "string", "description": "HH:MM"}},
            "required": ["sessao_id", "data", "hora"],
        },
        propor_remarcacao,
        "agenda",
        "scheduling.manage",
        "Preparando a remarcação",
        is_action=True,
    ),
    Tool(
        "propor_cancelamento",
        "Propõe desmarcar uma sessão. Não desmarca: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {"sessao_id": _SESSION, "motivo": {"type": "string"}},
            "required": ["sessao_id"],
        },
        propor_cancelamento,
        "agenda",
        "scheduling.manage",
        "Preparando o cancelamento",
        is_action=True,
    ),
    Tool(
        "propor_desfecho_sessoes",
        "Prepara um cartão para registrar de uma vez como foram as sessões passadas. Informe realizada ou falta só "
        "quando o terapeuta disser; o que ele não disse fica em branco para ele marcar no cartão. Sem a lista de "
        "sessões, entram todas as que estão sem registro. Não registra: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "sessoes": {
                    "type": "array",
                    "maxItems": MAX_OUTCOMES,
                    "items": {
                        "type": "object",
                        "properties": {"sessao_id": _SESSION, "como": {"type": "string", "enum": list(OUTCOMES)}},
                        "required": ["sessao_id"],
                    },
                },
                "todas_como": {
                    "type": "string",
                    "enum": list(OUTCOMES),
                    "description": "Só se o terapeuta disser que todas foram iguais.",
                },
            },
        },
        propor_desfecho_sessoes,
        "agenda",
        "scheduling.manage",
        "Preparando o registro das sessões",
        is_action=True,
    ),
    Tool(
        "propor_bloqueio",
        "Propõe bloquear a agenda (férias, almoço, reunião, compromisso). Sem horas, bloqueia o dia inteiro, de um dia "
        "a outro. Não cancela sessões já marcadas: o cartão avisa quais são. Não bloqueia: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "de": _DATE,
                "ate": _DATE,
                "hora_inicio": {"type": "string", "description": "HH:MM, só para bloquear parte de um dia."},
                "hora_fim": {"type": "string", "description": "HH:MM"},
                "motivo": {"type": "string", "enum": list(BLOCK_REASONS)},
                "profissional": _PROFESSIONAL,
            },
            "required": ["de"],
        },
        propor_bloqueio,
        "agenda",
        "scheduling.manage",
        "Preparando o bloqueio",
        is_action=True,
    ),
    Tool(
        "propor_cobranca",
        "Propõe criar uma cobrança (receita a receber) para um paciente. Não cria: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "valor": {"type": "number", "description": "Em reais, por exemplo 150.00. Vazio usa o valor da sessão do cadastro."},
                "vencimento": _DATE,
                "descricao": {"type": "string"},
            },
            "required": ["paciente"],
        },
        propor_cobranca,
        "financeiro",
        "finances.manage",
        "Preparando a cobrança",
        is_action=True,
    ),
    Tool(
        "propor_cobrancas_sessoes",
        "Propõe gerar de uma vez as cobranças das sessões realizadas que ainda não têm. Sem a lista de sessões, usa o "
        "período e o paciente informados. Para uma cobrança avulsa use propor_cobranca. Não cria: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "sessoes": {"type": "array", "maxItems": MAX_CHARGES, "items": _SESSION},
                "paciente": _PATIENT,
                "de": _DATE,
                "ate": _DATE,
                "vencimento": _DATE,
            },
        },
        propor_cobrancas_sessoes,
        "financeiro",
        "finances.manage",
        "Preparando as cobranças",
        is_action=True,
    ),
    Tool(
        "propor_pagamento",
        "Propõe registrar que uma cobrança foi paga, inteira ou em parte. Use depois de listar_cobrancas. Se o terapeuta "
        "não disse como a pessoa pagou, pergunte. Só registra o que já foi recebido: não cobra nem movimenta dinheiro. "
        "Não registra: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "cobranca_id": {"type": "integer", "description": "Número (id) da cobrança, como aparece em listar_cobrancas."},
                "forma": {"type": "string", "enum": list(PAYMENT_METHODS)},
                "valor": {"type": "number", "description": "Só se for parte do valor. Vazio usa o que falta pagar."},
                "data": _DATE,
            },
            "required": ["cobranca_id", "forma"],
        },
        propor_pagamento,
        "financeiro",
        "finances.manage",
        "Preparando o pagamento",
        is_action=True,
    ),
    Tool(
        "propor_lembretes_pagamento",
        "Prepara de uma vez um lembrete de pagamento para CADA paciente com cobrança vencida, com o total de cada um. "
        "Use sempre que pedirem para cobrar ou avisar todos os que estão em atraso, em vez de propor_mensagem um a um. "
        "Não envia: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {"canal": {"type": "string", "enum": ["whatsapp", "email"]}},
        },
        propor_lembretes_pagamento,
        "comunicacoes",
        "communications.manage",
        "Preparando os lembretes",
        is_action=True,
    ),
    Tool(
        "propor_mensagem",
        "Propõe enviar uma mensagem a UM paciente (lembrete, confirmação...). Para avisar todos os que estão com "
        "pagamento vencido use propor_lembretes_pagamento. Escreva o texto completo, "
        "acolhedor e sem informação clínica; use o marcador do paciente onde iria o nome. Não envia: o terapeuta revisa e confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "texto": {"type": "string"},
                "canal": {"type": "string", "enum": ["whatsapp", "email"]},
                "assunto": {"type": "string"},
                "tipo": {"type": "string", "enum": list(MESSAGE_CATEGORIES)},
                "sessao_id": _SESSION,
            },
            "required": ["paciente", "texto"],
        },
        propor_mensagem,
        "comunicacoes",
        "communications.manage",
        "Escrevendo a mensagem",
        is_action=True,
    ),
    Tool(
        "propor_documento",
        "Propõe preparar um documento (declaração, atestado, recibo, contrato...) a partir de um modelo da clínica. "
        "Cria só um rascunho com os dados do cadastro; o terapeuta revisa e gera o PDF. Não escreva conteúdo clínico.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "modelo": {
                    "type": "string",
                    "description": "Nome do modelo, como o terapeuta falou. Vazio devolve a lista de modelos.",
                },
                "titulo": {"type": "string"},
            },
            "required": ["paciente", "modelo"],
        },
        propor_documento,
        "documentos",
        "documents.manage",
        "Preparando o documento",
        is_action=True,
    ),
    Tool(
        "propor_formulario",
        "Propõe enviar um formulário da clínica (anamnese, escala, cadastro...) para o paciente responder. "
        "Não envia: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "formulario": {
                    "type": "string",
                    "description": "Nome do formulário. Vazio devolve a lista de formulários.",
                },
                "canal": {"type": "string", "enum": ["email", "link"]},
            },
            "required": ["paciente", "formulario"],
        },
        propor_formulario,
        "formularios",
        "forms.manage",
        "Preparando o formulário",
        is_action=True,
    ),
    Tool(
        "propor_lembrete_formulario",
        "Propõe reenviar por e-mail um formulário que o paciente ainda não respondeu, com um link novo. "
        "Use depois de formularios_pendentes. Não envia: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "formulario": {
                    "type": "string",
                    "description": "Nome do formulário, se o paciente tiver mais de um pendente.",
                },
            },
            "required": ["paciente"],
        },
        propor_lembrete_formulario,
        "formularios",
        "forms.manage",
        "Preparando o lembrete",
        is_action=True,
    ),
    Tool(
        "propor_formulario_novo",
        "Rascunha um formulário novo a partir do que o terapeuta descreveu (anamnese, cadastro, avaliação de "
        "satisfação...). Escreva perguntas claras, neutras e acolhedoras, sem pontuação nem conclusão diagnóstica, e "
        "não reproduza escalas validadas (elas já estão na biblioteca de modelos). Não salva: abre no editor para o "
        "terapeuta revisar.",
        {
            "type": "object",
            "properties": {
                "nome": {"type": "string"},
                "descricao": {"type": "string", "description": "Uma frase para o paciente, no topo do formulário."},
                "categoria": {"type": "string", "enum": list(FORM_CATEGORIES)},
                "perguntas": {
                    "type": "array",
                    "maxItems": MAX_QUESTIONS,
                    "items": {
                        "type": "object",
                        "properties": {
                            "tipo": {"type": "string", "enum": list(QUESTION_TYPES)},
                            "texto": {"type": "string"},
                            "obrigatoria": {"type": "boolean"},
                            "opcoes": {"type": "array", "items": {"type": "string"}},
                            "ajuda": {"type": "string"},
                        },
                        "required": ["tipo", "texto"],
                    },
                },
            },
            "required": ["nome", "perguntas"],
        },
        propor_formulario_novo,
        "formularios",
        "forms.manage",
        "Rascunhando o formulário",
        is_action=True,
    ),
    Tool(
        "documentos_pendentes",
        "Lista documentos emitidos que pedem atenção: rascunhos sem PDF, PDFs ainda não enviados ao paciente e "
        "enviados que o paciente ainda não baixou. Mostra se o paciente tem e-mail.",
        {"type": "object", "properties": {"paciente": _PATIENT}},
        documentos_pendentes,
        "documentos",
        "documents.view",
        "Conferindo os documentos",
    ),
    Tool(
        "propor_envio_documento",
        "Propõe enviar ao paciente, por e-mail, um documento com PDF já gerado (link pessoal de 72 horas). "
        "Não envia: o terapeuta confirma.",
        {
            "type": "object",
            "properties": {
                "paciente": _PATIENT,
                "documento": {
                    "type": "string",
                    "description": "Título ou número do documento, se o paciente tiver mais de um.",
                },
            },
            "required": ["paciente"],
        },
        propor_envio_documento,
        "documentos",
        "documents.manage",
        "Preparando o envio",
        is_action=True,
    ),
    Tool(
        "propor_modelo_documento",
        "Rascunha um modelo de documento novo (declaração, contrato terapêutico, termo, recibo...) a partir do que o "
        "terapeuta descreveu. Escreva em Markdown (# título, **negrito**, listas) e use campos automáticos como "
        "{{paciente.nome_completo}}, {{paciente.cpf}}, {{paciente.responsavel_nome}}, {{profissional.nome}}, "
        "{{profissional.registro_profissional}}, {{clinica.nome}}, {{documento.data_emissao}} e "
        "{{documento.local_emissao}}. Onde o terapeuta precisa completar, use colchetes, como [valor da sessão]. "
        "Não inclua diagnóstico, CID nem informação clínica, e não invente regras ou valores que ele não disse. "
        "Não salva: abre no editor para o terapeuta revisar.",
        {
            "type": "object",
            "properties": {
                "nome": {"type": "string"},
                "descricao": {"type": "string", "description": "Uma frase sobre quando usar o modelo."},
                "tipo": {"type": "string", "enum": list(DOCUMENT_TYPES)},
                "conteudo": {"type": "string", "description": "Texto do modelo em Markdown."},
            },
            "required": ["nome", "tipo", "conteudo"],
        },
        propor_modelo_documento,
        "documentos",
        "documents.manage",
        "Rascunhando o modelo",
        is_action=True,
    ),
)
TOOLS_BY_NAME = {tool.name: tool for tool in TOOLS}


def tools_for(ctx: ToolContext) -> list[Tool]:
    """Só o que a pessoa pode usar e deixou a Lia consultar."""

    allowed_sources = {item["key"] for item in available_sources(ctx.membership)} & ctx.sources
    return [
        tool
        for tool in TOOLS
        if (tool.source is None or tool.source in allowed_sources)
        and (tool.capability is None or ctx.can(tool.capability))
    ]


def run_tool(ctx: ToolContext, name: str, args: dict, allowed: list[Tool]) -> str:
    tool = next((item for item in allowed if item.name == name), None)
    if tool is None:
        return "Ferramenta indisponível para esta pessoa ou desligada. Responda sem ela."
    if ctx.organization is None and tool.source is not None:
        return "Sem clínica ativa: não há dados para consultar."
    try:
        return tool.run(ctx, args)
    except ToolError as exc:
        return f"Não foi possível: {exc}"
