/** Telas que a Lia conhece no mini chat. Para o servidor vai só a chave. */
export interface LiaScreen {
  key: string;
  label: string;
  /** Primeira fala da Lia, quando a tela pede um aviso. */
  hello?: string;
  prompts: LiaPrompt[];
}

export interface LiaPrompt {
  /** Terminado em espaço, só preenche a caixa para a pessoa completar. */
  text: string;
  /** Fonte de dados necessária; sem ela, a pergunta nem aparece. */
  needs?: string;
}

const SCREENS: Array<[prefix: string, screen: LiaScreen]> = [
  [
    "/dashboard/agenda",
    {
      key: "agenda",
      label: "Agenda",
      prompts: [
        { text: "Quais sessões desta semana ainda não foram confirmadas?", needs: "agenda" },
        { text: "Marque uma sessão para ", needs: "agenda" },
        { text: "Remarque a próxima sessão de ", needs: "agenda" },
      ],
    },
  ],
  [
    "/dashboard/patients",
    {
      key: "pacientes",
      label: "Pacientes",
      prompts: [
        { text: "Quem não volta há mais de 30 dias?", needs: "pacientes" },
        { text: "Faça um resumo administrativo de ", needs: "pacientes" },
        { text: "Escreva uma mensagem de boas-vindas para um novo paciente" },
      ],
    },
  ],
  [
    "/dashboard/records",
    {
      key: "prontuario",
      label: "Prontuários",
      hello: "Oi! Daqui eu não leio o prontuário, mas ajudo com o resto.",
      prompts: [
        { text: "Como organizo minhas anotações com a sua ajuda?" },
        { text: "Escreva um material simples sobre higiene do sono" },
        { text: "Prepare uma declaração de comparecimento para ", needs: "documentos" },
      ],
    },
  ],
  [
    "/dashboard/documentos",
    {
      key: "documentos",
      label: "Documentos",
      prompts: [
        { text: "Quais documentos ainda não foram enviados?", needs: "documentos" },
        { text: "Prepare uma declaração para ", needs: "documentos" },
        { text: "Crie um modelo de contrato terapêutico com regras de falta", needs: "documentos" },
      ],
    },
  ],
  [
    "/dashboard/formularios",
    {
      key: "formularios",
      label: "Formulários",
      prompts: [
        { text: "Quem ainda não respondeu os formulários?", needs: "formularios" },
        { text: "Monte um formulário de avaliação do atendimento", needs: "formularios" },
        { text: "Envie a anamnese para ", needs: "formularios" },
      ],
    },
  ],
  [
    "/dashboard/financeiro",
    {
      key: "financeiro",
      label: "Financeiro",
      prompts: [
        { text: "Quem está com pagamento vencido?", needs: "financeiro" },
        { text: "Compare o financeiro deste mês com o anterior", needs: "financeiro" },
        { text: "Crie uma cobrança para ", needs: "financeiro" },
      ],
    },
  ],
  [
    "/dashboard/comunicacoes",
    {
      key: "comunicacoes",
      label: "Comunicações",
      prompts: [
        { text: "Alguma mensagem falhou nos últimos dias?", needs: "comunicacoes" },
        { text: "Escreva um lembrete de sessão com pedido de confirmação" },
        { text: "Escreva um aviso de férias do consultório" },
      ],
    },
  ],
  ["/dashboard/notificacoes", { key: "notificacoes", label: "Notificações", prompts: [] }],
  ["/dashboard/assinatura", { key: "configuracoes", label: "Assinatura", prompts: [] }],
  [
    "/dashboard/configuracoes",
    {
      key: "configuracoes",
      label: "Configurações",
      prompts: [{ text: "Como bloqueio minhas férias na agenda?" }, { text: "Como convido alguém para a equipe?" }],
    },
  ],
];

const REPORTS: LiaScreen = {
  key: "relatorios",
  label: "Relatórios",
  prompts: [
    { text: "Como foi minha última semana?", needs: "agenda" },
    { text: "Compare os últimos três meses do financeiro", needs: "financeiro" },
  ],
};

const OVERVIEW: LiaScreen = {
  key: "visao_geral",
  label: "Visão geral",
  prompts: [
    { text: "Como está minha agenda nesta semana?", needs: "agenda" },
    { text: "Como foi minha última semana?", needs: "agenda" },
    { text: "Quem está com pagamento vencido?", needs: "financeiro" },
  ],
};

export function screenFor(pathname: string, view: string | null = null): LiaScreen {
  const found = SCREENS.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (found) return found[1];
  return view === "reports" ? REPORTS : OVERVIEW;
}

/** Só o que esta pessoa pode consultar e deixou ligado. */
export function promptsFor(screen: LiaScreen, sources: string[]): LiaPrompt[] {
  return screen.prompts.filter((prompt) => !prompt.needs || sources.includes(prompt.needs));
}
