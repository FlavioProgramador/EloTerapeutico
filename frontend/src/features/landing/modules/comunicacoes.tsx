import type { ModuleSpec } from "./types";
import { Avatar, Buttons, Cursor, Kpi, Pill, Row, Who, Window } from "./ui";

/* Todos os nomes e mensagens são fictícios. */

const TABS = ["Visão geral", "Histórico", "Modelos", "Automações", "Canais"];

const VisaoScreen = (
  <Window title="Comunicações" meta="últimos 30 dias" tabs={TABS} active={0}>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Entregues" value="412" tone="ok" />
      <Kpi label="Agendadas" value="38" />
      <Kpi label="Com erro" value="3" tone="bad" />
    </div>
    {[
      ["Aurora P.", "Lembrete de sessão · amanhã 9h", "WhatsApp", "Entregue", "ok", 2],
      ["Gil P.", "Cobrança em atraso", "E-mail", "Agendada", "wait", 0],
      ["Lívia P.", "Formulário da primeira consulta", "E-mail", "Respondido", "ok", 4],
    ].map(([name, sub, channel, status, tone, avatar]) => (
      <Row key={name as string}>
        <Avatar name={name as string} tone={avatar as number} />
        <Who name={sub as string} sub={`${name} · ${channel}`} />
        <Pill tone={tone as "ok" | "wait"}>{status as string}</Pill>
      </Row>
    ))}
  </Window>
);

const HistoricoScreen = (
  <Window title="Histórico" meta="Aurora P." tabs={TABS} active={1}>
    <div className="lp-x-chat">
      <span className="lp-x-msg" data-in>
        Olá, Aurora! Lembrete da sua sessão amanhã, segunda, às 9h. Confirma?
        <small>enviada ontem, 18:00 · WhatsApp</small>
      </span>
      <span className="lp-x-msg is-them" data-in>
        Confirmo, obrigada!
        <small>respondeu pelo link</small>
      </span>
      <span className="lp-x-msg" data-in>
        Presença confirmada. Até amanhã!
        <small>automática</small>
      </span>
    </div>
    <Row>
      <Who name="Tentativas" sub="1 entregue · 0 falhas" />
      <Pill>Entregue</Pill>
    </Row>
  </Window>
);

const ModelosScreen = (
  <Window title="Modelos" meta="9 modelos" tabs={TABS} active={2} actions={<Pill tone="dark">+ Novo</Pill>}>
    {[
      ["Lembrete de sessão", "WhatsApp e e-mail"],
      ["Confirmação de agendamento", "E-mail"],
      ["Cobrança em atraso", "WhatsApp"],
      ["Boas-vindas", "E-mail"],
    ].map(([name, sub]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill tone="muted">editar</Pill>
      </Row>
    ))}
    <div className="lp-x-card" data-in>
      <b>Lembrete de sessão</b>
      <small>{"Olá, {nome}! Sua sessão é {dia} às {hora}. Confirma? {link}"}</small>
    </div>
  </Window>
);

const AutomacoesScreen = (
  <Window title="Automações" tabs={TABS} active={3}>
    {[
      ["Lembrete 24 h antes", "Sessão agendada → WhatsApp", true],
      ["Cobrança no vencimento", "Cobrança vence → e-mail", true],
      ["Atraso de 3 dias", "Cobrança vencida → WhatsApp", true],
      ["Formulário não respondido", "Depois de um dia → e-mail", false],
    ].map(([name, sub, on]) => (
      <Row key={name as string}>
        <Who name={name as string} sub={sub as string} />
        <span className={on ? "lp-x-switch is-on" : "lp-x-switch"} aria-hidden="true" />
      </Row>
    ))}
    <div className="lp-x-card is-accent" data-in>
      <b>Respeita a preferência de cada paciente</b>
      <small>Quem pediu para não receber, não recebe</small>
    </div>
    <Cursor x="90%" y="62%" />
  </Window>
);

const CanaisScreen = (
  <Window title="Canais" tabs={TABS} active={4}>
    {[
      ["WhatsApp oficial", "número da clínica conectado", "Conectado", "ok"],
      ["WhatsApp manual", "abre a conversa já escrita", "Pronto", "ok"],
      ["E-mail", "Gmail, Outlook, Zoho, Brevo e outros", "Conectado", "ok"],
      ["No sistema", "sino de notificações da equipe", "Ativo", "ok"],
    ].map(([name, sub, status, tone]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill tone={tone as "ok"}>{status}</Pill>
      </Row>
    ))}
    <Buttons items={[["Enviar teste", true], ["Trocar provedor"]]} />
  </Window>
);

export const COMUNICACOES: ModuleSpec = {
  slug: "comunicacoes",
  name: "Comunicações",
  title: ["Lembrar, cobrar e avisar,", "sem esquecer."],
  lead:
    "WhatsApp e e-mail com a voz da clínica. Lembretes que o paciente confirma pelo link, cobranças, formulários e avisos automáticos, com o histórico de cada mensagem.",
  hero: {
    photo: { src: "/landing/fotos/celular-notebook.webp", alt: "Pessoa usa o celular ao lado do notebook" },
    screen: VisaoScreen,
    floats: [
      <Window key="lembrete" title="WhatsApp" actions={<Pill>entregue</Pill>}>
        <Who name="Lembrete: amanhã às 9h" sub="Aurora P. confirmou pelo link" />
      </Window>,
      <Window key="auto" title="Automação" actions={<Pill tone="new">ligada</Pill>}>
        <Who name="Lembrete 24 h antes" sub="para todas as sessões" />
      </Window>,
    ],
  },
  stats: [
    { value: 4, label: "canais: WhatsApp, manual, e-mail e sistema" },
    { value: 24, suffix: "h", label: "antes da sessão, o lembrete padrão" },
    { value: 5, label: "abas para acompanhar tudo" },
  ],
  pains: {
    photo: { src: "/landing/fotos/paciente-celular.webp", alt: "Mulher lê uma mensagem no celular" },
    title: ["A mensagem certa,", "na hora certa."],
    items: [
      { before: "Mandar lembrete um por um", after: "O lembrete sai sozinho, e a confirmação volta para a agenda." },
      { before: "Cobrar no constrangimento", after: "Cobrança e atraso com texto da clínica, pelo canal que o paciente prefere." },
      { before: "Não saber se a mensagem chegou", after: "Histórico com entrega, falha e resposta de cada envio." },
    ],
  },
  tabs: [
    {
      id: "visao-geral",
      label: "Visão geral",
      title: "O que saiu, o que vai sair e o que falhou",
      text: "Entregas, envios agendados e erros do período, com o que precisa da sua atenção primeiro.",
      points: ["Entregues e agendadas", "Erros para revisar", "Por período"],
      screen: VisaoScreen,
    },
    {
      id: "historico",
      label: "Histórico",
      title: "Cada mensagem com a resposta do paciente",
      text: "A conversa de cada envio: quando saiu, por qual canal, se chegou e o que o paciente respondeu pelo link.",
      points: ["Entrega e tentativas", "Resposta pelo link", "Por paciente"],
      screen: HistoricoScreen,
    },
    {
      id: "modelos",
      label: "Modelos",
      title: "Os textos com a voz da clínica",
      text: "Lembrete, confirmação, cobrança e boas-vindas, com campos que se preenchem sozinhos.",
      points: ["Campos automáticos", "Um texto por canal", "Prévia antes de salvar"],
      screen: ModelosScreen,
    },
    {
      id: "automacoes",
      label: "Automações",
      title: "Regras que trabalham sozinhas",
      text: "Escolha o que dispara a mensagem e quando: lembrete antes da sessão, cobrança no vencimento, atraso, formulário sem resposta.",
      points: ["Disparo por evento", "Antecedência ajustável", "Respeita a preferência do paciente"],
      screen: AutomacoesScreen,
    },
    {
      id: "canais",
      label: "Canais",
      title: "WhatsApp oficial, manual e e-mail",
      text: "Conecte o número oficial da clínica ou use o WhatsApp manual, que abre a conversa já escrita. O e-mail funciona com os provedores mais usados.",
      points: ["WhatsApp oficial ou manual", "Gmail, Outlook, Zoho e outros", "Envio de teste antes de usar"],
      screen: CanaisScreen,
    },
  ],
  links: [
    { module: "Agenda", slug: "agenda", text: "A confirmação volta para a sessão." },
    { module: "Financeiro", slug: "financeiro", text: "Link de pagamento e aviso de atraso." },
    { module: "Formulários", slug: "formularios", text: "O link do formulário vai pelo canal certo." },
    { module: "Lia", slug: "lia", text: "Rascunha mensagens para você revisar." },
  ],
  access: {
    owner: { level: "all", text: "Gerencia canais, modelos e automações." },
    admin: { level: "all", text: "Gerencia canais, modelos e automações." },
    therapist: { level: "own", text: "Envia e acompanha as mensagens dos próprios pacientes." },
    receptionist: { level: "all", text: "Envia lembretes e acompanha as entregas." },
    finance: { level: "none", text: "Não acessa comunicações." },
    viewer: { level: "none", text: "Não acessa comunicações." },
  },
  faq: [
    { q: "Preciso do WhatsApp oficial?", a: "Não. O WhatsApp manual abre a conversa já escrita no seu celular ou computador. O oficial envia sozinho." },
    { q: "Qual e-mail posso usar?", a: "O da sua clínica, em Gmail, Outlook, Microsoft 365, Zoho, Yahoo, Hostinger, Brevo e outros." },
    { q: "O paciente pode parar de receber?", a: "Pode. A preferência de cada paciente é respeitada em todos os envios." },
  ],
  next: { slug: "lia", name: "Lia" },
};
