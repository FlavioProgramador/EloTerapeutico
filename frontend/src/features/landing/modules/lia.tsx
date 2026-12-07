import type { ModuleSpec } from "./types";
import { Buttons, Cursor, Kpi, Pill, Row, Who, Window } from "./ui";

/* Conversas de exemplo, com dados fictícios. Pacientes aparecem como [P1], como a Lia faz de verdade. */

const TABS = ["Conversa", "Consultar dados", "Propor ações", "Escrever", "Limites"];

function Chat({ items }: { items: Array<[string, string?]> }) {
  return (
    <div className="lp-x-chat">
      {items.map(([text, who]) => (
        <span key={text} className={who === "me" ? "lp-x-msg is-them" : "lp-x-msg"} data-in>
          {text}
        </span>
      ))}
    </div>
  );
}

const ConversaScreen = (
  <Window title="Lia" meta="conversa livre" tabs={TABS} active={0}>
    <Chat
      items={[
        ["Como está a minha semana?", "me"],
        ["Você tem 16 sessões de segunda a sexta. Quinta está mais cheia, com 4 sessões, duas online. Há uma vaga na terça às 10h."],
        ["E as cobranças?", "me"],
        ["R$ 2.160 a receber e uma cobrança vencida há 3 dias. Quer que eu prepare o lembrete de atraso?"],
      ]}
    />
  </Window>
);

const DadosScreen = (
  <Window title="Lia" meta="consultando" tabs={TABS} active={1}>
    <Chat items={[["Quem está sem retorno há mais de 30 dias?", "me"]]} />
    <div className="lp-x-card" data-in>
      <b>Consultei a agenda e o histórico</b>
      <small>3 pacientes: [P1], [P2] e [P3]</small>
    </div>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Sem retorno" value="3" tone="wait" />
      <Kpi label="Última sessão" value="há 34 dias" />
      <Kpi label="Faltas" value="1" />
    </div>
  </Window>
);

const AcoesScreen = (
  <Window title="Lia" meta="proposta" tabs={TABS} active={2}>
    <Chat items={[["Marca a [P1] na terça às 10h", "me"]]} />
    <div className="lp-x-card is-accent" data-in>
      <b>Proposta: agendar sessão</b>
      <small>[P1] · terça, 10h · presencial · Helena H.</small>
      <Buttons items={[["Confirmar", true], ["Editar"], ["Descartar"]]} />
    </div>
    <Row>
      <Who name="Nada acontece sem o seu toque" sub="A Lia propõe; você confirma" />
      <Pill tone="dark">seguro</Pill>
    </Row>
    <Cursor x="16%" y="58%" />
  </Window>
);

const EscreverScreen = (
  <Window title="Lia" meta="rascunho" tabs={TABS} active={3}>
    {[
      ["Mensagem para paciente", "lembretes, remarcações, boas-vindas"],
      ["Organizar anotações", "em tópicos, sem acrescentar nada"],
      ["Texto de documento", "declarações e contratos"],
      ["Material psicoeducativo", "temas gerais, em linguagem simples"],
    ].map(([name, sub]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill tone="muted">rascunho</Pill>
      </Row>
    ))}
    <div className="lp-x-note" data-in>
      <span className="lp-x-note-h">
        <b>Higiene do sono</b>
        <Pill>para revisar</Pill>
      </span>
      <p>- Deitar e acordar no mesmo horário<br />- Evitar telas uma hora antes de dormir</p>
    </div>
  </Window>
);

const LimitesScreen = (
  <Window title="O que a Lia não faz" tabs={TABS} active={4}>
    {[
      ["Diagnóstico ou hipótese diagnóstica", "nem CID, nem DSM"],
      ["Prescrição ou comentário sobre medicação", "a decisão é do profissional"],
      ["Inventar fatos sobre pacientes", "usa só o que você escreveu e os dados do sistema"],
      ["Ver nome, CPF ou telefone", "nomes viram [P1]; contatos são removidos"],
    ].map(([name, sub]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill tone="bad">não faz</Pill>
      </Row>
    ))}
    <div className="lp-x-card" data-in>
      <b>Em risco à vida</b>
      <small>Lembra o protocolo de crise, o CVV (188) e o SAMU (192)</small>
    </div>
  </Window>
);

export const LIA: ModuleSpec = {
  slug: "lia",
  name: "Lia",
  title: ["Lia organiza,", "você decide."],
  lead:
    "A assistente do consultório consulta a agenda e o financeiro, escreve rascunhos e propõe ações que você confirma com um toque. Não faz diagnóstico e não vê o nome dos pacientes.",
  hero: {
    photo: { src: "/landing/fotos/notebook-sorriso.webp", alt: "Mulher sorri olhando para o notebook" },
    screen: ConversaScreen,
    floats: [
      <Window key="proposta" title="Proposta" actions={<Pill tone="new">confirmar</Pill>}>
        <Who name="Agendar [P1] · terça, 10h" sub="presencial · Helena H." />
      </Window>,
      <Window key="sigilo" title="Sigilo" actions={<Pill tone="dark">[P1]</Pill>}>
        <Who name="Nomes viram marcadores" sub="CPF e telefone são removidos" />
      </Window>,
    ],
  },
  stats: [
    { value: 6, label: "tarefas prontas para usar" },
    { value: 5, label: "tipos de ação que ela propõe" },
    { value: 0, label: "diagnósticos: isso é com você" },
  ],
  pains: {
    photo: { src: "/landing/fotos/sessao-anotacoes.webp", alt: "Terapeuta faz anotações durante uma conversa" },
    title: ["Menos tarefa,", "mais presença."],
    items: [
      { before: "Procurar informação em várias telas", after: "Pergunte em português e ela consulta os dados." },
      { before: "Escrever a mesma mensagem toda semana", after: "Rascunhos de mensagens e documentos para você revisar." },
      { before: "Medo de a IA passar do limite", after: "Ela não diagnostica, não prescreve e não age sem você." },
    ],
  },
  tabs: [
    {
      id: "conversa",
      label: "Conversa",
      title: "Pergunte como perguntaria à recepção",
      text: "Sobre a semana, as cobranças, quem faltou ou como usar o sistema. A Lia responde com os dados da sua clínica.",
      points: ["Em português, direto", "Com os dados do consultório", "Histórico de conversas"],
      screen: ConversaScreen,
    },
    {
      id: "consultar",
      label: "Consultar dados",
      title: "Ela busca na agenda e no financeiro",
      text: "Sessões, comparecimento, cobranças e pacientes sem retorno, sempre dentro do que o seu cargo pode ver.",
      points: ["Respeita as suas permissões", "Números reais, não estimativas", "Pacientes como [P1]"],
      screen: DadosScreen,
    },
    {
      id: "acoes",
      label: "Propor ações",
      title: "Ela propõe; você confirma",
      text: "Agendar, remarcar, cancelar, cobrar e enviar mensagem. Cada ação chega como proposta, e nada acontece sem o seu toque.",
      points: ["Agendar e remarcar", "Cobrar e enviar mensagem", "Sempre com a sua confirmação"],
      screen: AcoesScreen,
    },
    {
      id: "escrever",
      label: "Escrever",
      title: "Rascunhos para você revisar",
      text: "Mensagens, anotações organizadas, textos de documentos e materiais psicoeducativos. Tudo sai como rascunho.",
      points: ["Mensagens e documentos", "Anotações em tópicos", "Sempre para revisar"],
      screen: EscreverScreen,
    },
    {
      id: "limites",
      label: "Limites",
      title: "O que a Lia nunca faz",
      text: "Não faz diagnóstico, não prescreve e não decide conduta clínica. Não vê nome, CPF nem telefone dos pacientes.",
      points: ["Sem diagnóstico", "Sem dados de contato", "Protocolo em risco à vida"],
      screen: LimitesScreen,
    },
  ],
  links: [
    { module: "Agenda", slug: "agenda", text: "Agenda, remarca e cancela com a sua confirmação." },
    { module: "Financeiro", slug: "financeiro", text: "Consulta cobranças e propõe lembretes." },
    { module: "Comunicações", slug: "comunicacoes", text: "Rascunha mensagens com a voz da clínica." },
    { module: "Relatórios", slug: "relatorios", text: "Escreve o relatório do mês com números reais." },
  ],
  access: {
    owner: { level: "all", text: "Usa a Lia com os dados da clínica." },
    admin: { level: "all", text: "Usa a Lia com os dados da clínica." },
    therapist: { level: "own", text: "Usa a Lia com os próprios dados." },
    receptionist: { level: "none", text: "Não usa a Lia." },
    finance: { level: "none", text: "Não usa a Lia." },
    viewer: { level: "none", text: "Não usa a Lia." },
  },
  faq: [
    { q: "A Lia faz diagnóstico?", a: "Não. Ela não sugere hipótese diagnóstica, CID ou DSM, não prescreve e não decide conduta." },
    { q: "Ela vê os dados dos pacientes?", a: "Os nomes viram marcadores como [P1], e CPF, e-mail e telefone são removidos antes de qualquer envio." },
    { q: "Ela faz coisas sozinha?", a: "Não. Toda ação, como agendar ou cobrar, chega como proposta e só acontece quando você confirma." },
  ],
  next: { slug: "agenda", name: "Agenda" },
};
