"""Guia de uso e novidades do Elo: a fonte única da página de Suporte e da Lia.

Texto curto e mantido à mão: quando uma tela mudar de nome ou lugar, ajuste
aqui. Um artigo novo aparece no Suporte e a Lia passa a usá-lo.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Literal


@dataclass(frozen=True)
class Category:
    slug: str
    title: str
    description: str


@dataclass(frozen=True)
class Article:
    slug: str
    category: str
    title: str
    # Sem acento e em minúsculas: é como a pergunta chega para a comparação.
    keywords: tuple[str, ...]
    text: str
    steps: tuple[str, ...] = ()
    href: str = ""
    frequent: bool = False

    @property
    def plain(self) -> str:
        """Artigo em texto corrido, como a Lia lê."""

        return " ".join([self.text, *(f"{number}) {step}" for number, step in enumerate(self.steps, 1))])


@dataclass(frozen=True)
class NewsItem:
    slug: str
    published_on: date
    kind: Literal["new", "improved", "fixed"]
    title: str
    text: str
    article: str = ""


CATEGORIES: tuple[Category, ...] = (
    Category("primeiros-passos", "Primeiros passos", "Configurar a clínica e começar a atender."),
    Category("agenda", "Agenda e atendimento", "Sessões, faltas, feriados, vídeo e agendamento online."),
    Category("pacientes", "Pacientes e documentos", "Cadastro, formulários, documentos e exportação."),
    Category("financeiro", "Financeiro e relatórios", "Cobranças, repasses, notas, recibos e análises."),
    Category("equipe", "Equipe e segurança", "Convites, acesso de cada papel e proteção da conta."),
    Category("configuracoes", "Configurações e mensagens", "Dados da clínica, WhatsApp, plano e conta."),
)

ARTICLES: tuple[Article, ...] = (
    Article(
        "configurar-clinica",
        "primeiros-passos",
        "O que configurar antes de atender",
        ("comecar", "primeiros passos", "configurar clinica", "configure sua clinica", "por onde comeco", "configurar antes"),
        "O cartão Configure sua clínica, na Visão geral, mostra os passos que faltam e leva direto a cada um. "
        "Dá para dispensar e trazer de volta em Configurações, Outras configurações.",
        (
            "Cadastre os primeiros pacientes.",
            "Monte a agenda da semana.",
            "Preencha logo, telefone e endereço da clínica.",
            "Adicione PIX ou conta bancária.",
            "Crie um modelo de documento.",
            "Prepare a nota fiscal, ou informe que não emite.",
        ),
        "/dashboard",
        True,
    ),
    Article(
        "dados-clinica",
        "primeiros-passos",
        "Dados da clínica",
        ("dados da clinica", "endereco", "logo", "cnpj", "horario de funcionamento", "dados bancarios", "conselho"),
        "Em Configurações, Clínica, ficam o nome, o contato, os dados fiscais, o horário de funcionamento, o banco e o "
        "seu registro profissional. Cada bloco abre separado e é salvo sozinho. Valem para toda a equipe, menos o "
        "registro, que é de cada profissional.",
        (),
        "/dashboard/configuracoes?tab=clinica",
        True,
    ),
    Article(
        "valor-duracao",
        "primeiros-passos",
        "Valor e duração padrão da sessão",
        ("valor padrao", "duracao", "tempo de sessao", "preco", "atendimento", "configurar valor"),
        "Em Configurações, Atendimento e cobrança, defina o valor padrão das sessões e as políticas de falta. Ao "
        "agendar, o valor sugerido vem nesta ordem: convênio, cadastro do paciente, tipo de atendimento e padrão.",
        (),
        "/dashboard/configuracoes?tab=atendimento",
    ),
    Article(
        "falar-com-lia",
        "primeiros-passos",
        "Usar a Lia",
        ("lia", "assistente", "inteligencia artificial", "perguntar"),
        "A Lia responde dúvidas sobre o sistema, consulta a agenda e o financeiro e prepara agendamentos e mensagens "
        "para você confirmar. Ela não lê prontuários e não faz diagnóstico.",
        (),
        "/dashboard/lia",
        True,
    ),
    Article(
        "marcar-sessao",
        "agenda",
        "Marcar uma sessão",
        ("marcar", "agendar", "sessao", "consulta", "horario", "agenda", "nova sessao"),
        "No topo de qualquer tela, clique em Nova sessão (ou abra Agenda e clique num horário livre). A Lia também pode "
        'preparar o agendamento: peça "marque a sessão de [paciente] na quinta às 14h" e confirme no cartão.',
        (
            "Escolha o paciente, a data e o horário.",
            "Escolha a modalidade (presencial ou online) e confira o valor.",
            "Para sessões que se repetem, ligue a repetição e escolha a frequência.",
        ),
        "/dashboard/agenda",
        True,
    ),
    Article(
        "remarcar-falta",
        "agenda",
        "Remarcar, desmarcar ou registrar falta",
        ("remarcar", "desmarcar", "cancelar", "falta", "faltou", "confirmar presenca", "reagendar"),
        "Em Agenda, clique na sessão para abrir os detalhes. Ali estão as opções de confirmar, remarcar, "
        "marcar como realizada, registrar falta e cancelar (o cancelamento pede um motivo).",
        (),
        "/dashboard/agenda",
        True,
    ),
    Article(
        "bloquear-horarios",
        "agenda",
        "Bloquear horários e férias",
        ("bloquear", "bloqueio", "ferias", "folga", "indisponivel"),
        "Em Agenda, use Bloquear horário para fechar um período (almoço, folga, férias). Horários bloqueados "
        "não aparecem como livres para marcar sessões.",
        (),
        "/dashboard/agenda",
    ),
    Article(
        "feriados",
        "agenda",
        "Feriados da clínica",
        ("feriado", "feriados", "recesso", "nacional", "dia fechado"),
        "Em Configurações, Feriados, cadastre os dias em que a clínica fecha ou pede atenção ao agendar. Um botão "
        "inclui os feriados nacionais de uma vez, sem repetir os que já existem.",
        (),
        "/dashboard/configuracoes?tab=feriados",
    ),
    Article(
        "grade-conflitos",
        "agenda",
        "Intervalo, início e fim da agenda e conflitos",
        ("intervalo", "grade", "fuso", "conflito", "sobreposicao", "hora inicial", "hora final"),
        "Em Configurações, Agenda, escolha o intervalo da grade, a hora inicial e a final. O aviso de conflito alerta "
        "quando duas sessões se sobrepõem no mesmo profissional, sala ou paciente.",
        (),
        "/dashboard/configuracoes?tab=agenda",
    ),
    Article(
        "tipos-salas-convenios",
        "agenda",
        "Tipos de atendimento, salas e convênios",
        ("tipo de atendimento", "sala", "salas", "convenio", "convenios", "plano de saude"),
        "Os três ficam em Configurações, no grupo Atendimento. O tipo traz duração e valor ao agendar; a sala tem cor e "
        "pode ser virtual; o convênio guarda quanto paga por tipo de atendimento. O que já foi usado é desativado, "
        "nunca apagado do histórico.",
        (),
        "/dashboard/configuracoes?tab=tipos",
    ),
    Article(
        "agendamento-online",
        "agenda",
        "Agendamento online",
        ("agendamento online", "link de agendamento", "pagina publica", "autoagendamento", "paciente marcar sozinho"),
        "Em Configurações, Agendamento online, cuide da página em que o paciente pede um horário: endereço, cores, "
        "regras, quem aparece e a política que ele aceita. Dá para exigir CPF e um código por WhatsApp, e decidir se "
        "os pedidos são aprovados um a um ou sozinhos.",
        (),
        "/dashboard/configuracoes?tab=agendamento",
        True,
    ),
    Article(
        "pacotes",
        "agenda",
        "Pacotes de sessões",
        ("pacote", "pacotes", "saldo de sessoes"),
        "Em Agenda, abra a aba de pacotes e clique em Novo pacote. Informe paciente, quantidade de sessões, "
        "validade e valor total. Ao marcar sessões do paciente, escolha o pacote para descontar do saldo.",
        (),
        "/dashboard/agenda",
    ),
    Article(
        "teleconsulta",
        "agenda",
        "Teleconsulta",
        ("teleconsulta", "online", "video", "videochamada", "atendimento online", "link da sessao"),
        "Marque a sessão com modalidade online. A sala de vídeo é criada junto com a sessão; abra a sessão na "
        "Agenda para entrar e para enviar o link ao paciente.",
        (),
        "/dashboard/agenda",
    ),
    Article(
        "cadastrar-paciente",
        "pacientes",
        "Cadastrar paciente",
        ("cadastrar", "novo paciente", "paciente", "cadastro", "cpf", "responsavel"),
        "Abra Pacientes e clique em Novo paciente. Nome completo, data de nascimento e CPF são obrigatórios; "
        "telefone, e-mail, valor da sessão e convênio são opcionais. O valor da sessão do cadastro vira o padrão "
        "das sessões e cobranças desse paciente.",
        (),
        "/dashboard/patients",
        True,
    ),
    Article(
        "menu-paciente",
        "pacientes",
        "Enviar formulário e exportar dados de um paciente",
        ("exportar paciente", "tres pontinhos", "menu do paciente", "dados do paciente", "formulario por link", "exportar dados de um paciente"),
        "Na lista de pacientes, o menu de três pontinhos reúne as ações daquele paciente. Nele você envia um formulário "
        "por link e exporta os dados, sem abrir a ficha.",
        (),
        "/dashboard/patients",
    ),
    Article(
        "formularios",
        "pacientes",
        "Formulários e anamnese",
        ("formulario", "anamnese", "questionario", "enviar formulario", "respostas"),
        "Abra Formulários para criar ou escolher um formulário e enviá-lo ao paciente. As respostas chegam para "
        "sua revisão na mesma tela. A Lia mostra quantos estão sem resposta, mas não lê as respostas.",
        (),
        "/dashboard/formularios",
        True,
    ),
    Article(
        "documentos",
        "pacientes",
        "Documentos (declarações, contratos)",
        ("documento", "declaracao", "contrato", "atestado de comparecimento", "modelo", "pdf", "assinatura"),
        "Abra Documentos e clique em Gerar documento. Escolha o modelo e o paciente; os campos como nome e data "
        "são preenchidos sozinhos. Revise o texto e gere o PDF. Modelos próprios ficam na aba de modelos.",
        (),
        "/dashboard/documentos",
        True,
    ),
    Article(
        "identidade-documentos",
        "pacientes",
        "Logo, cores e rodapé dos documentos",
        ("identidade visual", "papel timbrado", "cabecalho", "rodape", "cor do documento", "logo do documento"),
        "Em Configurações, Documentos, escolha logo, cores, cabeçalho e rodapé dos PDFs e veja a prévia ao lado. A "
        "mudança vale para os próximos documentos; os já gerados não mudam.",
        (),
        "/dashboard/configuracoes?tab=documentos",
    ),
    Article(
        "lancar-receita-despesa",
        "financeiro",
        "Lançar receita ou despesa",
        ("receita", "despesa", "lancamento", "lancar", "transacao", "financeiro", "conta"),
        "Abra Financeiro e clique em Nova receita (ou despesa). Informe valor, vencimento e descrição; para "
        "receitas, escolha o paciente. Se já foi pago, ligue Já foi pago e informe a forma de pagamento.",
        (),
        "/dashboard/financeiro",
        True,
    ),
    Article(
        "cobrar-paciente",
        "financeiro",
        "Cobrar um paciente",
        ("cobrar", "cobranca", "pix", "boleto", "vencida", "inadimplente", "pagamento atrasado"),
        "Em Financeiro, use Nova cobrança para gerar uma cobrança e enviá-la ao paciente. Cobranças vencidas "
        "aparecem destacadas na lista. A Lia pode listar quem está com pagamento vencido e preparar a mensagem "
        "de cobrança para você revisar e enviar.",
        (),
        "/dashboard/financeiro",
        True,
    ),
    Article(
        "marcar-pago",
        "financeiro",
        "Marcar pagamento como recebido",
        ("recebido", "pago", "quitar", "baixa", "confirmar pagamento"),
        "Em Financeiro, abra o menu da cobrança na lista e escolha a opção de marcar como paga, informando a "
        "data e a forma de pagamento.",
        (),
        "/dashboard/financeiro",
    ),
    Article(
        "recibo-pdf",
        "financeiro",
        "Emitir recibo em PDF",
        ("recibo", "emitir recibo", "comprovante"),
        "Em Financeiro, abra o menu de uma receita paga e clique em Recibo (PDF). Há um recibo por cobrança: baixar de "
        "novo traz o mesmo número. Ele não substitui a nota fiscal nem o recibo do Receita Saúde.",
        (),
        "/dashboard/financeiro",
    ),
    Article(
        "mensalidades",
        "financeiro",
        "Mensalidades",
        ("mensalidade", "mensal", "plano mensal", "assinatura do paciente", "recorrente"),
        "Em Financeiro, abra a aba de mensalidades e clique em Nova mensalidade: escolha o paciente, o valor "
        "mensal e o dia de vencimento. O sistema gera as cobranças de cada mês.",
        (),
        "/dashboard/financeiro",
    ),
    Article(
        "categorias-fornecedores",
        "financeiro",
        "Categorias de despesa e fornecedores",
        ("categoria de despesa", "categorias", "fornecedor", "fornecedores"),
        "Ficam em Configurações, no grupo Financeiro. Categorias agrupam as despesas e fornecedores guardam contato e "
        "dados bancários. Os dois aparecem ao lançar uma despesa.",
        (),
        "/dashboard/configuracoes?tab=categorias",
    ),
    Article(
        "repasses",
        "financeiro",
        "Repasse aos profissionais",
        ("repasse", "repasses", "comissao", "fechamento", "porcentagem", "quanto pagar ao profissional"),
        "O Elo calcula quanto cada profissional recebe pelas sessões realizadas, mesmo que o paciente ainda não tenha "
        "pago. Confirmar o fechamento cria a despesa em Contas a pagar; o Elo não faz o pagamento.",
        (
            "Em Configurações, Repasse, crie a regra: percentual ou valor fixo.",
            "Em Financeiro, Repasses, gere o rascunho do mês e confira as sessões.",
            "Confirme com a data de vencimento.",
        ),
        "/dashboard/financeiro?aba=repasses",
        True,
    ),
    Article(
        "nota-fiscal",
        "financeiro",
        "Nota fiscal (NFS-e)",
        ("nota fiscal", "nfs-e", "nfse", "nota", "iss", "contador", "contabilidade"),
        "O Elo organiza e você emite no portal oficial. Não pedimos certificado nem senha. A planilha do mês para a "
        "contabilidade sai no botão da própria tela.",
        (
            "Em Configurações, Nota fiscal, complete o checklist e ative.",
            "Em Financeiro, Notas fiscais, abra a cobrança e copie os dados para o portal.",
            "Depois de emitir, registre número, data e link ou PDF.",
        ),
        "/dashboard/financeiro?aba=notas",
    ),
    Article(
        "receita-saude",
        "financeiro",
        "Receita Saúde e Carnê-Leão",
        ("receita saude", "carne-leao", "carne leao", "recibo da receita", "imposto de renda"),
        "Para quem atende como pessoa física. O Elo prepara o arquivo do mês e a Receita emite os recibos na importação. "
        "Uma cobrança tem recibo ou nota fiscal, nunca os dois.",
        (
            "Em Configurações, Receita Saúde, confira seu CPF, profissão e registro.",
            "Complete o CPF dos pacientes que aparecem na lista.",
            "Prepare o arquivo e importe no Carnê-Leão Web.",
            "Volte e clique em Já importei, para o mês não se repetir.",
        ),
        "/dashboard/configuracoes?tab=receita-saude",
    ),
    Article(
        "relatorios",
        "financeiro",
        "Relatórios",
        ("relatorio", "relatorios", "comparecimento", "indicadores", "faturamento", "exportar"),
        "Abra Relatórios para ver comparecimento, faltas, cancelamentos, faturamento e pacientes em risco de "
        'abandono, filtrando por período. A Lia também responde perguntas como "compare novembro com outubro".',
        (),
        "/dashboard?view=reports",
    ),
    Article(
        "equipe",
        "equipe",
        "Equipe e convites",
        ("equipe", "convidar", "secretaria", "recepcionista", "membro", "permissao", "acesso"),
        "Em Configurações, na parte de equipe, use Convidar para chamar outra pessoa. O papel define o acesso: "
        "a recepção vê agenda e pacientes, mas não o financeiro nem o prontuário.",
        (),
        "/dashboard/configuracoes?tab=equipe",
        True,
    ),
    Article(
        "seguranca",
        "equipe",
        "Segurança da conta",
        ("senha", "dois fatores", "2fa", "autenticacao", "seguranca", "login", "sessoes ativas"),
        "Em Configurações, na parte de segurança, troque a senha, ligue a verificação em duas etapas e encerre "
        "sessões abertas em outros aparelhos.",
        (),
        "/dashboard/configuracoes?tab=seguranca",
        True,
    ),
    Article(
        "privacidade",
        "equipe",
        "Privacidade e dados (LGPD)",
        ("lgpd", "privacidade", "exportar dados", "meus dados", "excluir conta", "consentimento"),
        "Em Configurações, na parte de privacidade, você baixa uma cópia dos seus dados e pede a exclusão da "
        "conta. O prontuário fica criptografado e a Lia não tem acesso a ele.",
        (),
        "/dashboard/configuracoes?tab=privacidade",
    ),
    Article(
        "whatsapp",
        "configuracoes",
        "Lembretes e mensagens por WhatsApp",
        ("lembrete", "whatsapp", "aniversario", "mensagem automatica", "aviso de cancelamento"),
        "Em Configurações, WhatsApp, ligue lembretes, aniversário, cobrança e avisos. Nada vem ligado. No modo manual, o "
        "Elo prepara a mensagem e você envia; no modo API, o envio é automático e exige canal conectado.",
        (),
        "/dashboard/configuracoes?tab=whatsapp",
        True,
    ),
    Article(
        "comunicacoes",
        "configuracoes",
        "Canais, modelos e automações",
        ("mensagem", "email", "automacao", "automacoes", "automatico", "comunicacao", "notificar", "canal", "canais"),
        "Abra Comunicações. Em Automações você liga lembretes automáticos (por exemplo, véspera da sessão). "
        "Para conectar e-mail ou WhatsApp Business, configure os canais na mesma tela. Mensagens por WhatsApp "
        "manual abrem no seu celular para você enviar.",
        (),
        "/dashboard/comunicacoes",
    ),
    Article(
        "plano",
        "configuracoes",
        "Plano e assinatura do Elo",
        ("plano", "assinatura", "fatura", "upgrade", "mudar plano", "cancelar plano"),
        "Abra Assinatura no menu, ou Configurações, Assinatura, para ver seu plano e as faturas e mudar de plano.",
        (),
        "/dashboard/configuracoes?tab=assinatura",
        True,
    ),
    Article(
        "encerrar-conta",
        "configuracoes",
        "Encerrar a conta da clínica",
        ("encerrar", "encerrar conta", "fechar conta", "sair do elo"),
        "Em Configurações, Encerrar conta, o proprietário baixa os dados e pede o encerramento com a senha e o nome da "
        "clínica. São 30 dias para desistir e nada é apagado: prontuários têm prazo legal de guarda.",
        (),
        "/dashboard/configuracoes?tab=encerrar",
    ),
    Article(
        "pedir-funcionalidade",
        "configuracoes",
        "Pedir uma funcionalidade",
        ("sugestao", "ideia", "funcionalidade", "votar", "melhoria"),
        "Abra o Suporte no ícone de interrogação e entre em Ideias: veja o que outras pessoas pediram, vote e envie a "
        "sua. As ideias passam por uma revisão e aparecem sem o seu nome e sem o da clínica. Não inclua dados de "
        "pacientes.",
        (),
        "/suporte?aba=ideias",
    ),
)

# Da mais recente para a mais antiga.
NEWS: tuple[NewsItem, ...] = (
    NewsItem(
        "suporte",
        date(2026, 11, 30),
        "new",
        "Suporte dentro do Elo",
        "Ajuda com busca, novidades e um espaço para pedir e votar em melhorias.",
        "pedir-funcionalidade",
    ),
    NewsItem(
        "nota-fiscal",
        date(2026, 11, 30),
        "new",
        "Controle de notas fiscais",
        "Checklist da nota, recebidos do mês com o que falta emitir e planilha para a contabilidade. A emissão continua "
        "no portal oficial.",
        "nota-fiscal",
    ),
    NewsItem(
        "receita-saude",
        date(2026, 11, 30),
        "improved",
        "Receita Saúde sem recibo repetido",
        "A profissão fica salva, a tela mostra quem está sem CPF e Já importei tira as cobranças do próximo arquivo.",
        "receita-saude",
    ),
    NewsItem(
        "encerrar-conta",
        date(2026, 11, 30),
        "new",
        "Encerramento com prazo para desistir",
        "O proprietário baixa os dados e pede o encerramento, com 30 dias para voltar atrás.",
        "encerrar-conta",
    ),
    NewsItem(
        "whatsapp",
        date(2026, 11, 30),
        "new",
        "WhatsApp da clínica",
        "Lembretes, aniversário, cobrança e avisos num só lugar, com envio manual ou automático.",
        "whatsapp",
    ),
    NewsItem(
        "agendamento-online",
        date(2026, 11, 30),
        "improved",
        "Página de agendamento com a sua marca",
        "Endereço próprio, cores, regras, política de aceite e confirmação do telefone por código.",
        "agendamento-online",
    ),
    NewsItem(
        "documentos",
        date(2026, 11, 30),
        "new",
        "Identidade visual dos documentos",
        "Logo, cores, cabeçalho e rodapé dos PDFs, com prévia.",
        "identidade-documentos",
    ),
    NewsItem(
        "repasses",
        date(2026, 11, 30),
        "new",
        "Repasses aos profissionais",
        "Regras por profissional, convênio, tipo ou paciente e fechamento do mês que vira despesa.",
        "repasses",
    ),
    NewsItem(
        "pacientes",
        date(2026, 11, 30),
        "new",
        "Configure sua clínica e novas ações do paciente",
        "Os primeiros passos na Visão geral, formulário por link e exportação dos dados de um paciente.",
        "configurar-clinica",
    ),
    NewsItem(
        "cadastros",
        date(2026, 11, 30),
        "new",
        "Salas, tipos, convênios, categorias e fornecedores",
        "Cadastros da clínica ligados à agenda e ao financeiro.",
        "tipos-salas-convenios",
    ),
    NewsItem(
        "clinica",
        date(2026, 11, 30),
        "improved",
        "Dados da clínica para toda a equipe",
        "Clínica, agenda e feriados passam a valer para a organização inteira.",
        "dados-clinica",
    ),
)
