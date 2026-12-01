"""Guia de uso do Elo Terapêutico para a Lia responder "como faço...?".

Texto curto e mantido à mão: quando uma tela mudar de nome ou lugar, ajuste
aqui. A busca é por palavras, sem IA, e devolve no máximo três tópicos.
"""

from __future__ import annotations

import unicodedata
from dataclasses import dataclass


@dataclass(frozen=True)
class HelpTopic:
    title: str
    keywords: tuple[str, ...]
    text: str


TOPICS: tuple[HelpTopic, ...] = (
    HelpTopic(
        "Marcar uma sessão",
        ("marcar", "agendar", "sessao", "consulta", "horario", "agenda", "nova sessao"),
        "No topo de qualquer tela, clique em Nova sessão (ou abra Agenda e clique num horário livre). "
        "Escolha o paciente, data, horário, modalidade (presencial ou online) e valor. Para sessões que "
        "se repetem, ligue a repetição e escolha a frequência. A Lia também pode preparar o agendamento: "
        "peça \"marque a sessão de [paciente] na quinta às 14h\" e confirme no cartão.",
    ),
    HelpTopic(
        "Remarcar, desmarcar ou registrar falta",
        ("remarcar", "desmarcar", "cancelar", "falta", "faltou", "confirmar presenca", "reagendar"),
        "Em Agenda, clique na sessão para abrir os detalhes. Ali estão as opções de confirmar, remarcar, "
        "marcar como realizada, registrar falta e cancelar (o cancelamento pede um motivo).",
    ),
    HelpTopic(
        "Bloquear horários e férias",
        ("bloquear", "bloqueio", "ferias", "folga", "indisponivel", "feriado"),
        "Em Agenda, use Bloquear horário para fechar um período (almoço, folga, férias). Horários bloqueados "
        "não aparecem como livres para marcar sessões.",
    ),
    HelpTopic(
        "Pacotes de sessões",
        ("pacote", "pacotes", "saldo de sessoes"),
        "Em Agenda, abra a aba de pacotes e clique em Novo pacote. Informe paciente, quantidade de sessões, "
        "validade e valor total. Ao marcar sessões do paciente, escolha o pacote para descontar do saldo.",
    ),
    HelpTopic(
        "Cadastrar paciente",
        ("cadastrar", "novo paciente", "paciente", "cadastro", "cpf", "responsavel"),
        "Abra Pacientes e clique em Novo paciente. Nome completo, data de nascimento e CPF são obrigatórios; "
        "telefone, e-mail, valor da sessão e convênio são opcionais. O valor da sessão do cadastro vira o padrão "
        "das sessões e cobranças desse paciente.",
    ),
    HelpTopic(
        "Lançar receita ou despesa",
        ("receita", "despesa", "lancamento", "lancar", "transacao", "financeiro", "conta"),
        "Abra Financeiro e clique em Nova receita (ou despesa). Informe valor, vencimento e descrição; para "
        "receitas, escolha o paciente. Se já foi pago, ligue Já foi pago e informe a forma de pagamento.",
    ),
    HelpTopic(
        "Cobrar um paciente",
        ("cobrar", "cobranca", "pix", "boleto", "vencida", "inadimplente", "pagamento atrasado"),
        "Em Financeiro, use Nova cobrança para gerar uma cobrança e enviá-la ao paciente. Cobranças vencidas "
        "aparecem destacadas na lista. A Lia pode listar quem está com pagamento vencido e preparar a mensagem "
        "de cobrança para você revisar e enviar.",
    ),
    HelpTopic(
        "Marcar pagamento como recebido",
        ("recebido", "pago", "quitar", "baixa", "confirmar pagamento"),
        "Em Financeiro, abra o menu da cobrança na lista e escolha a opção de marcar como paga, informando a "
        "data e a forma de pagamento.",
    ),
    HelpTopic(
        "Mensalidades",
        ("mensalidade", "mensal", "plano mensal", "assinatura do paciente", "recorrente"),
        "Em Financeiro, abra a aba de mensalidades e clique em Nova mensalidade: escolha o paciente, o valor "
        "mensal e o dia de vencimento. O sistema gera as cobranças de cada mês.",
    ),
    HelpTopic(
        "Documentos (declarações, contratos)",
        ("documento", "declaracao", "contrato", "atestado de comparecimento", "modelo", "pdf", "assinatura"),
        "Abra Documentos e clique em Gerar documento. Escolha o modelo e o paciente; os campos como nome e data "
        "são preenchidos sozinhos. Revise o texto e gere o PDF. Modelos próprios ficam na aba de modelos.",
    ),
    HelpTopic(
        "Formulários e anamnese",
        ("formulario", "anamnese", "questionario", "enviar formulario", "respostas"),
        "Abra Formulários para criar ou escolher um formulário e enviá-lo ao paciente. As respostas chegam para "
        "sua revisão na mesma tela. A Lia mostra quantos estão sem resposta, mas não lê as respostas.",
    ),
    HelpTopic(
        "Lembretes e mensagens automáticas",
        ("lembrete", "whatsapp", "mensagem", "email", "automacao", "automatico", "comunicacao", "notificar"),
        "Abra Comunicações. Em Automações você liga lembretes automáticos (por exemplo, véspera da sessão). "
        "Para conectar e-mail ou WhatsApp Business, configure os canais na mesma tela. Mensagens por WhatsApp "
        "manual abrem no seu celular para você enviar.",
    ),
    HelpTopic(
        "Teleconsulta",
        ("teleconsulta", "online", "video", "videochamada", "atendimento online", "link da sessao"),
        "Marque a sessão com modalidade online. A sala de vídeo é criada junto com a sessão; abra a sessão na "
        "Agenda para entrar e para enviar o link ao paciente.",
    ),
    HelpTopic(
        "Relatórios",
        ("relatorio", "relatorios", "comparecimento", "indicadores", "faturamento", "exportar"),
        "Abra Relatórios para ver comparecimento, faltas, cancelamentos, faturamento e pacientes em risco de "
        "abandono, filtrando por período. A Lia também responde perguntas como \"compare novembro com outubro\".",
    ),
    HelpTopic(
        "Valor e duração padrão da sessão",
        ("valor padrao", "duracao", "tempo de sessao", "preco", "atendimento", "configurar valor"),
        "Em Configurações, na parte de atendimento, defina o valor e a duração padrão das sessões. O valor do "
        "cadastro do paciente, quando existe, tem prioridade.",
    ),
    HelpTopic(
        "Equipe e convites",
        ("equipe", "convidar", "secretaria", "recepcionista", "membro", "permissao", "acesso"),
        "Em Configurações, na parte de equipe, use Convidar para chamar outra pessoa. O papel define o acesso: "
        "a recepção vê agenda e pacientes, mas não o financeiro nem o prontuário.",
    ),
    HelpTopic(
        "Segurança da conta",
        ("senha", "dois fatores", "2fa", "autenticacao", "seguranca", "login", "sessoes ativas"),
        "Em Configurações, na parte de segurança, troque a senha, ligue a verificação em duas etapas e encerre "
        "sessões abertas em outros aparelhos.",
    ),
    HelpTopic(
        "Plano e assinatura do Elo",
        ("plano", "assinatura", "fatura", "upgrade", "mudar plano", "cancelar plano"),
        "Abra Assinatura no menu para ver seu plano, faturas e mudar de plano.",
    ),
    HelpTopic(
        "Privacidade e dados (LGPD)",
        ("lgpd", "privacidade", "exportar dados", "meus dados", "excluir conta", "consentimento"),
        "Em Configurações, na parte de privacidade, você baixa uma cópia dos seus dados e pede a exclusão da "
        "conta. O prontuário fica criptografado e a Lia não tem acesso a ele.",
    ),
)


def _fold(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text or "")
    return "".join(char for char in normalized if not unicodedata.combining(char)).lower()


def search_help(question: str) -> str:
    query = _fold(question)
    scored = []
    for topic in TOPICS:
        score = sum(3 if " " in keyword else 1 for keyword in topic.keywords if keyword in query)
        if score:
            scored.append((score, topic))
    if not scored:
        names = "; ".join(topic.title for topic in TOPICS)
        return (
            "Não achei esse assunto no guia. Diga com franqueza que não tem certeza e sugira procurar no menu "
            f"ou falar com o suporte. Assuntos do guia: {names}."
        )
    scored.sort(key=lambda item: -item[0])
    return "\n\n".join(f"{topic.title}: {topic.text}" for _, topic in scored[:3])
