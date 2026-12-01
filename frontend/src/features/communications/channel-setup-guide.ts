/**
 * Passo a passo de cada provedor de canal: o que criar, onde criar e o que
 * ainda não funciona. Texto voltado ao profissional, sem jargão técnico.
 */
export interface SetupStep {
  title: string;
  detail: string;
  link?: { label: string; href: string };
}

export interface ProviderSetupGuide {
  /** Resumo de uma linha do que é preciso. */
  needs: string;
  steps: SetupStep[];
  /** Limitações conhecidas que o profissional precisa saber antes de ativar. */
  caveats?: string[];
}

export const PROVIDER_SETUP_GUIDES: Record<string, ProviderSetupGuide> = {
  in_app: {
    needs: "Nada a criar. As notificações aparecem dentro do Elo.",
    steps: [
      {
        title: "Ajuste como o aviso aparece",
        detail: "Escolha se o aviso aparece no painel, se toca som e por quanto tempo fica na tela.",
      },
      {
        title: "Teste",
        detail: "O teste cria uma notificação para você mesmo.",
      },
    ],
  },
  django_email: {
    needs: "Nada a criar. O envio usa o servidor de e-mail da plataforma.",
    steps: [
      {
        title: "Defina o remetente",
        detail:
          "Use o nome do consultório e um e-mail de resposta que você leia. As respostas dos pacientes vão para ele.",
      },
      {
        title: "Valide e envie um teste",
        detail: "A mensagem de teste vai para o e-mail da sua conta no Elo.",
      },
      {
        title: "Ative o canal",
        detail: "Depois de receber o teste, ative o canal para liberar lembretes e automações por e-mail.",
      },
    ],
  },
  smtp: {
    needs: "Servidor, porta, usuário e senha de app do seu provedor de e-mail.",
    steps: [
      {
        title: "Gere uma senha de app",
        detail:
          "No Google Workspace ou Gmail, ative a verificação em duas etapas e crie uma senha de app. Em outros provedores, procure por \"senha de app\" ou \"credenciais SMTP\".",
        link: { label: "Senhas de app do Google", href: "https://myaccount.google.com/apppasswords" },
      },
      {
        title: "Informe o servidor",
        detail:
          "Gmail: smtp.gmail.com, porta 587, TLS ligado. Microsoft 365: smtp.office365.com, porta 587, TLS ligado. Use TLS ou SSL, nunca os dois.",
      },
      {
        title: "Use o mesmo e-mail como remetente",
        detail: "O e-mail do remetente precisa ser o da conta autenticada, senão o provedor recusa o envio.",
      },
      {
        title: "Valide e envie um teste",
        detail: "A mensagem de teste vai para o e-mail da sua conta no Elo.",
      },
    ],
  },
  whatsapp_manual: {
    needs: "Nada a criar. Você envia pelo seu próprio WhatsApp.",
    steps: [
      {
        title: "Como funciona",
        detail:
          "O Elo prepara a mensagem e abre o WhatsApp com o texto pronto. Você confere e toca em enviar.",
      },
      {
        title: "Confirme o envio",
        detail: "Depois de enviar, marque a mensagem como enviada no Elo para manter o histórico correto.",
      },
      {
        title: "Teste",
        detail: "O teste abre uma conversa com o telefone do seu perfil.",
      },
    ],
  },
  meta_cloud: {
    needs: "App na Meta com WhatsApp, ID do número, ID da conta e token permanente.",
    steps: [
      {
        title: "Crie o app na Meta",
        detail: "Crie um app do tipo Empresa e adicione o produto WhatsApp.",
        link: { label: "Meta for Developers", href: "https://developers.facebook.com/apps" },
      },
      {
        title: "Copie os identificadores",
        detail:
          "Em WhatsApp → Configuração da API, copie o ID do número de telefone e o ID da conta do WhatsApp Business.",
      },
      {
        title: "Gere um token permanente",
        detail:
          "No Gerenciador de Negócios, crie um usuário do sistema, dê acesso ao app e gere um token com as permissões whatsapp_business_messaging e whatsapp_business_management.",
        link: {
          label: "Usuários do sistema",
          href: "https://business.facebook.com/settings/system-users",
        },
      },
      {
        title: "Segredo e token de verificação",
        detail:
          "O segredo do app fica em Configurações do app → Básico. O token de verificação é uma senha longa que você mesmo inventa.",
      },
      {
        title: "Valide e envie um teste",
        detail: "O teste vai para o telefone do seu perfil, que precisa ter conversado com o número comercial nas últimas 24 horas.",
      },
    ],
    caveats: [
      "A Meta só aceita texto livre até 24 horas depois da última mensagem do paciente. Fora dessa janela exige modelos aprovados, que o Elo ainda não envia. Para lembretes, use o WhatsApp manual ou o e-mail.",
      "O retorno de entrega e leitura da Meta ainda não é processado: o histórico mostra a mensagem como enviada.",
    ],
  },
  twilio: {
    needs: "Conta Twilio com Account SID, Auth Token e um número habilitado para SMS.",
    steps: [
      {
        title: "Crie a conta",
        detail: "Abra uma conta na Twilio. A conta de teste só envia para números verificados nela.",
        link: { label: "Criar conta Twilio", href: "https://www.twilio.com/try-twilio" },
      },
      {
        title: "Copie as credenciais",
        detail: "No painel da Twilio, copie o Account SID e o Auth Token da conta.",
        link: { label: "Console da Twilio", href: "https://console.twilio.com/" },
      },
      {
        title: "Escolha o número remetente",
        detail:
          "Em Phone Numbers, compre ou selecione um número com SMS. Envios para o Brasil podem exigir cadastro do remetente na Twilio.",
      },
      {
        title: "Valide e envie um teste",
        detail: "O teste vai para o telefone do seu perfil. Cada SMS é cobrado pela Twilio.",
      },
    ],
    caveats: [
      "O retorno de entrega da Twilio ainda não é processado: o histórico mostra o SMS como enviado.",
      "O limite mensal informado aqui é só uma anotação; o controle de gasto fica no painel da Twilio.",
    ],
  },
};

export function providerSetupGuide(providerId: string): ProviderSetupGuide | null {
  return PROVIDER_SETUP_GUIDES[providerId] ?? null;
}

/** Onde o teste do canal chega (o backend só aceita o contato da própria conta). */
export function testDestinationLabel(channel: string): string {
  if (channel === "email") return "o e-mail da sua conta";
  if (channel === "in_app") return "as suas notificações no Elo";
  return "o telefone cadastrado no seu perfil";
}
