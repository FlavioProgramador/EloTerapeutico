import { cn } from "@/lib/utils";

import type { ModuleSpec } from "./types";
import { Avatar, Bar, Buttons, Cursor, Kpi, Pill, Row, Who, Window } from "./ui";

/* Todos os nomes, horários e valores são fictícios. */

const TABS = ["Calendário", "Lista de espera", "Agendamento online", "Calendários", "Recorrências", "Pacotes", "Telemedicina"];

type Ev = [string, string, "ok" | "wait" | "video" | "block" | "done"];
const WEEK: Array<[string, Ev[]]> = [
  ["seg 7", [["08:00", "Aurora P.", "ok"], ["09:00", "Aurora P.", "done"], ["12:00", "Flora P.", "wait"], ["16:00", "Hugo P.", "ok"]]],
  ["ter 8", [["08:00", "Benício P.", "ok"], ["14:00", "Gil P.", "wait"], ["18:00", "Lívia P.", "video"]]],
  ["qua 9", [["10:00", "Celeste P.", "ok"], ["14:00", "Hugo P.", "wait"], ["19:00", "Lívia P.", "video"]]],
  ["qui 10", [["10:00", "Dario P.", "ok"], ["16:00", "Íris P.", "ok"], ["17:00", "Dario P.", "video"]]],
  ["sex 11", [["12:00", "Estela P.", "ok"], ["16:00", "Jonas P.", "wait"], ["18:00", "Bloqueado", "block"]]],
];

function Week({ tall = false }: { tall?: boolean }) {
  return (
    <div className="lp-x-week">
      {WEEK.map(([day, events]) => (
        <div key={day} className={cn("lp-x-day", tall && "is-tall")}>
          <b>{day}</b>
          {events.map(([time, who, kind]) => (
            <span key={time + who} className={cn("lp-x-ev", `is-${kind}`)} data-in>
              <time>{time}</time> {who}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

const CalendarScreen = (
  <Window
    title="Semana 7–11 dez"
    meta="16 sessões"
    tabs={TABS}
    active={0}
    actions={
      <span className="lp-x-legend">
        <i className="is-ok" />
        confirmada <i className="is-wait" />
        aguardando <i className="is-video" />
        vídeo
      </span>
    }
  >
    <Week tall />
    <Cursor x="47%" y="58%" />
  </Window>
);

const WaitlistScreen = (
  <Window title="Lista de espera" meta="4 pessoas" tabs={TABS} active={1} actions={<Pill tone="dark">+ Adicionar</Pill>}>
    {[
      ["Kátia Paciente", "seg e qua · manhã · com Helena H."],
      ["Hugo Paciente", "qui · noite · online · com Otávio H."],
      ["Íris Paciente", "qualquer dia · tarde · presencial"],
      ["Jonas Paciente", "ter e sex · qualquer profissional"],
    ].map(([name, sub], index) => (
      <Row key={name}>
        <span className="lp-x-n">{index + 1}</span>
        <Who name={name} sub={sub} />
      </Row>
    ))}
    <div className="lp-x-card is-accent" data-in>
      <b>Vaga aberta · qui, 10 dez, 17:00</b>
      <small>Combina com Hugo P. · a oferta por link vale 24 horas</small>
      <Buttons items={[["Oferecer a vaga", true], ["Ver detalhes"]]} />
    </div>
    <Cursor x="16%" y="86%" />
  </Window>
);

const OnlineScreen = (
  <Window title="Pedidos de horário" tabs={TABS} active={2} actions={<Pill tone="new">3 aguardando</Pill>}>
    {[
      ["qui, 3 dez · 09:00 · online", "Marina F. · paciente novo · “Primeira vez em terapia.”"],
      ["qui, 3 dez · 14:00 · presencial", "Rafael F. · paciente novo"],
      ["sex, 4 dez · 10:00 · online", "Sofia F. · indicação de uma amiga"],
    ].map(([when, sub]) => (
      <Row key={when}>
        <Who name={when} sub={sub} />
        <Buttons items={[["Recusar"], ["Confirmar", true]]} />
      </Row>
    ))}
    <div className="lp-x-split" data-in>
      <div className="lp-x-card">
        <b>Esperando vaga</b>
        <small>Vera F. · manhã</small>
        <small>Tiago F. · noite</small>
      </div>
      <div className="lp-x-card">
        <b>Página da clínica</b>
        <small>elo.app/agendar/horizonte</small>
        <Bar value={0.62} />
      </div>
    </div>
    <Cursor x="86%" y="27%" />
  </Window>
);

const ExternalScreen = (
  <Window title="Calendários" tabs={TABS} active={3}>
    <div className="lp-x-card" data-in>
      <b>Suas sessões no Google, Outlook ou Apple</b>
      <small>Um link secreto que o seu calendário assina. O título mostra só as iniciais: “Sessão · C.F.”</small>
      <span className="lp-x-code">https://elo.app/agenda/••••••••••••••.ics</span>
    </div>
    <div className="lp-x-card" data-in>
      <b>Seus compromissos viram bloqueio</b>
      <small>O Elo lê só os horários ocupados, sem título, e tira esses horários da agenda online.</small>
    </div>
    <div className="lp-x-week is-small">
      {["seg", "ter", "qua", "qui", "sex"].map((day, index) => (
        <div key={day} className="lp-x-day">
          <b>{day}</b>
          {index % 2 === 0 ? (
            <span className="lp-x-ev is-block" data-in>
              Ocupado
            </span>
          ) : null}
          <span className="lp-x-ev is-ok" data-in>
            Sessão · {["A.P.", "B.P.", "C.P.", "D.P.", "E.P."][index]}
          </span>
        </div>
      ))}
    </div>
  </Window>
);

const RecurrenceScreen = (
  <Window title="Recorrências" meta="3 ativas" tabs={TABS} active={4}>
    {[
      ["Lívia Paciente", "qua 19:00 · quinzenal · online", 3],
      ["Dario Paciente", "qui 17:00 · semanal · online", 1],
      ["Aurora Paciente", "seg 09:00 · semanal", 2],
    ].map(([name, sub, tone]) => (
      <Row key={name as string}>
        <Avatar name={name as string} tone={tone as number} />
        <Who name={name as string} sub={sub as string} />
        <Pill>Ativa</Pill>
      </Row>
    ))}
    <div className="lp-x-card" data-in>
      <b>Mudar o horário da série de Dario</b>
      <small>De qui 17:00 para qui 18:00</small>
      <Buttons items={[["Só esta"], ["Esta e as próximas", true], ["Todas"]]} />
    </div>
    <Cursor x="44%" y="88%" />
  </Window>
);

const PackagesScreen = (
  <Window title="Pacotes" tabs={TABS} active={5} actions={<Pill tone="dark">+ Novo pacote</Pill>}>
    {[
      ["Flora P. · trimestral", "3 de 12 sessões · vale até 28/02", 0.25, "Ativo"],
      ["Celeste P. · mensal", "1 de 4 sessões · vale até 30/12", 0.25, "Ativo"],
      ["Benício P. · 8 sessões", "7 de 8 sessões · vale até 15/01", 0.875, "Quase no fim"],
    ].map(([name, sub, value, status]) => (
      <div key={name as string} className="lp-x-pack" data-in>
        <Who name={name as string} sub={sub as string} />
        <Pill tone={status === "Ativo" ? "ok" : "wait"}>{status as string}</Pill>
        <Bar value={value as number} />
      </div>
    ))}
    <div className="lp-x-split" data-in>
      <Kpi label="Sessões vendidas" value="24" />
      <Kpi label="Já realizadas" value="11" />
    </div>
  </Window>
);

const TeleScreen = (
  <Window title="Atendimentos online" meta="hoje" tabs={TABS} active={6}>
    {[
      ["10:00", "Celeste P.", "abre às 09:45", "Iniciar", "dark"],
      ["11:00", "Aurora P.", "convite enviado", "WhatsApp", "ok"],
      ["16:00", "Íris P.", "sem convite", "Enviar", "wait"],
    ].map(([time, name, sub, pill, tone]) => (
      <Row key={time}>
        <time className="lp-x-time">{time}</time>
        <Who name={name} sub={sub} />
        <Pill tone={tone as "dark" | "ok" | "wait"}>{pill}</Pill>
      </Row>
    ))}
    <div className="lp-x-video" data-in>
      <span className="lp-x-live">
        <i /> sala de espera
      </span>
      <b>Celeste P. está esperando</b>
      <small>Vídeo cifrado de ponta a ponta · no navegador</small>
    </div>
  </Window>
);

export const AGENDA: ModuleSpec = {
  slug: "agenda",
  name: "Agenda",
  title: ["A semana inteira", "num lugar só."],
  lead:
    "Sessões presenciais e online, séries que se repetem, pacotes, lista de espera e a página onde o paciente marca sozinho. Tudo ligado ao prontuário e ao financeiro.",
  hero: {
    photo: { src: "/landing/fotos/consultorio.webp", alt: "Consultório com duas poltronas e uma planta" },
    screen: (
      <Window title="Dezembro" meta="45 sessões" tabs={TABS.slice(0, 4)} active={0}>
        <Week />
      </Window>
    ),
    floats: [
      <Window key="pedido" title="Novo pedido online" actions={<Pill tone="new">novo</Pill>}>
        <Who name="qui, 3 dez · 09:00" sub="Marina F. · primeira vez" />
        <Buttons items={[["Confirmar", true], ["Recusar"]]} />
      </Window>,
      <Window key="lembrete" title="Lembrete" actions={<Pill>confirmou</Pill>}>
        <Row>
          <Avatar name="Aurora Paciente" tone={2} />
          <Who name="Aurora P." sub="Confirmou pelo WhatsApp" />
        </Row>
      </Window>,
    ],
  },
  stats: [
    { value: 7, label: "abas na agenda" },
    { value: 3, label: "visões: dia, semana e mês" },
    { value: 24, suffix: "h", label: "de antecedência no lembrete, por padrão" },
  ],
  pains: {
    photo: { src: "/landing/fotos/sessao-anotacoes.webp", alt: "Terapeuta anota enquanto conversa com uma paciente" },
    title: ["O que a agenda", "tira das suas costas."],
    items: [
      { before: "Paciente esquece e falta", after: "Lembrete com confirmação vai sozinho, e a resposta aparece na sessão." },
      { before: "Horário vago sem ninguém saber", after: "A lista de espera mostra quem combina com a vaga que abriu." },
      { before: "Remarcar a série inteira na mão", after: "Mude uma sessão, as próximas ou todas, com aviso de conflito." },
      { before: "Agenda pessoal batendo com a do consultório", after: "Seus compromissos viram bloqueio, sem expor nada." },
    ],
  },
  tabs: [
    {
      id: "calendario",
      label: "Calendário",
      title: "O dia, a semana e o mês de cada profissional",
      text: "As cores mostram o que está confirmado, o que espera resposta, o que é por vídeo e o que foi realizado. Bloqueios e feriados aparecem no próprio dia.",
      points: ["Filtros por paciente, sala, modalidade e situação", "Remarcar pelo detalhe da sessão", "Exportar o período em CSV"],
      screen: CalendarScreen,
    },
    {
      id: "lista-de-espera",
      label: "Lista de espera",
      title: "Quem quer um horário, na ordem em que pediu",
      text: "Cada pessoa diz os dias, o período, a modalidade e com quem prefere. Quando uma sessão é cancelada, o Elo mostra quem combina com a vaga.",
      points: ["Oferta da vaga por link, com prazo", "A primeira resposta fica com o horário", "Sem dado clínico, só preferências"],
      screen: WaitlistScreen,
      isNew: true,
    },
    {
      id: "agendamento-online",
      label: "Agendamento online",
      title: "Uma página para o paciente marcar sozinho",
      text: "Você abre os horários e escolhe: aprovar cada pedido ou confirmar sozinho. Quem não acha vaga pede um aviso e recebe um e-mail quando abrir.",
      points: ["Página com a cor e a logo da clínica", "Ficha criada quando a pessoa é nova", "Aviso de vaga por e-mail"],
      screen: OnlineScreen,
      isNew: true,
    },
    {
      id: "calendarios",
      label: "Calendários",
      title: "Sua agenda no Google, no Outlook ou no Apple",
      text: "As sessões vão para o calendário do celular só com as iniciais do paciente. E os compromissos pessoais voltam para o Elo como bloqueio, sem título.",
      points: ["Assinatura por link secreto", "Paciente nunca aparece por extenso", "Link novo desliga o antigo"],
      screen: ExternalScreen,
      isNew: true,
    },
    {
      id: "recorrencias",
      label: "Recorrências",
      title: "A série inteira em um clique",
      text: "Semanal, quinzenal ou em dias escolhidos, com data de fim ou número de sessões. Mudar o horário vale para uma, para as próximas ou para todas.",
      points: ["Conflitos avisados antes de criar", "Pausar e retomar sem perder nada", "Cancelar uma, as próximas ou todas"],
      screen: RecurrenceScreen,
    },
    {
      id: "pacotes",
      label: "Pacotes",
      title: "Pacotes de sessões com o saldo à vista",
      text: "Quantas sessões foram contratadas, quantas já foram feitas e até quando o pacote vale. A cobrança pode nascer junto, no financeiro.",
      points: ["Agendar as sessões do pacote de uma vez", "Falta e cancelamento seguem a sua regra", "Aviso quando o pacote está no fim"],
      screen: PackagesScreen,
    },
    {
      id: "telemedicina",
      label: "Telemedicina",
      title: "A sala de vídeo abre no navegador",
      text: "Cada sessão online tem a sua sala. O convite vai por WhatsApp ou e-mail e só libera a entrada perto do horário. Ninguém instala nada.",
      points: ["Vídeo cifrado de ponta a ponta", "Convite com prazo e uso controlado", "Sala de espera até você entrar"],
      screen: TeleScreen,
    },
  ],
  links: [
    { module: "Prontuário", slug: "prontuario", text: "A sessão realizada abre a evolução do dia." },
    { module: "Financeiro", slug: "financeiro", text: "Cada sessão confirmada vira cobrança." },
    { module: "Comunicações", slug: "comunicacoes", text: "Lembrete e confirmação saem sozinhos." },
    { module: "Relatórios", slug: "relatorios", text: "Faltas, ocupação e agendamento online por período." },
  ],
  access: {
    owner: { level: "all", text: "Vê e organiza todas as agendas." },
    admin: { level: "all", text: "Vê e organiza todas as agendas." },
    therapist: { level: "own", text: "Organiza a própria agenda." },
    receptionist: { level: "all", text: "Marca, remarca e confirma, sem abrir prontuário." },
    finance: { level: "none", text: "Não acessa a agenda." },
    viewer: { level: "view", text: "Vê as agendas, sem alterar." },
  },
  faq: [
    { q: "Dá para atender presencial e online na mesma agenda?", a: "Sim. A modalidade é escolhida em cada sessão, e as online ganham a sala de vídeo automaticamente." },
    { q: "O paciente pode marcar sozinho?", a: "Pode, pela página de agendamento online da clínica. Você decide se aprova cada pedido ou se confirma sozinho." },
    { q: "A recepção consegue ver o prontuário?", a: "Não. A recepção cuida da agenda de toda a equipe, mas o prontuário fica só com quem atende." },
  ],
  next: { slug: "prontuario", name: "Prontuário" },
};
