import type { ModuleSpec } from "./types";
import { Bar, Kpi, Pill, Row, Who, Window } from "./ui";

/* Todos os números são fictícios. */

const TABS = ["Indicadores", "Atendimentos", "Pacientes", "Financeiro", "Agendamento online"];

function Columns({ values, accent = values.length - 1 }: { values: number[]; accent?: number }) {
  return (
    <span className="lp-x-cols" data-in>
      {values.map((value, index) => (
        <i key={index} className={index === accent ? "is-on" : undefined} style={{ height: `${value}%` }} />
      ))}
    </span>
  );
}

const IndicadoresScreen = (
  <Window title="Indicadores" meta="nov × out" tabs={TABS} active={0}>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Sessões" value="186" note="+12% no mês" tone="ok" />
      <Kpi label="Comparecimento" value="92%" note="+3 pontos" tone="ok" />
      <Kpi label="Receita" value="R$ 28,4 mil" note="+8% no mês" />
    </div>
    <Columns values={[58, 66, 72, 78, 84, 92]} />
    {[
      ["Otávio Horizonte", "84 sessões · 94% de comparecimento", 0.94],
      ["Helena Horizonte", "72 sessões · 90% de comparecimento", 0.9],
    ].map(([name, sub, value]) => (
      <div key={name as string} className="lp-x-pack" data-in>
        <Who name={name as string} sub={sub as string} />
        <Pill>{Math.round((value as number) * 100)}%</Pill>
        <Bar value={value as number} tone="ok" />
      </div>
    ))}
  </Window>
);

const AtendimentosScreen = (
  <Window title="Atendimentos" meta="novembro" tabs={TABS} active={1}>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Realizadas" value="171" tone="ok" />
      <Kpi label="Faltas" value="9" tone="bad" />
      <Kpi label="Canceladas" value="6" />
    </div>
    <div className="lp-x-stack" data-in>
      <i style={{ flex: 62 }} className="is-ok" />
      <i style={{ flex: 30 }} className="is-video" />
      <i style={{ flex: 8 }} className="is-muted" />
    </div>
    <span className="lp-x-legend">
      <i className="is-ok" /> presencial 62% <i className="is-video" /> online 30% <i className="is-wait" /> outros 8%
    </span>
  </Window>
);

const PacientesScreen = (
  <Window title="Pacientes" meta="novembro" tabs={TABS} active={2}>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Ativos" value="64" />
      <Kpi label="Novos" value="7" tone="ok" />
      <Kpi label="Sem retorno" value="5" tone="wait" />
    </div>
    <Columns values={[30, 38, 44, 52, 58, 64]} />
    {[
      ["Faixa etária mais comum", "25 a 34 anos"],
      ["Como chegaram", "indicação · agendamento online · Instagram"],
    ].map(([name, sub]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
      </Row>
    ))}
  </Window>
);

const FinanceiroScreen = (
  <Window title="Financeiro" meta="novembro" tabs={TABS} active={3}>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Recebido" value="R$ 28,4 mil" tone="ok" />
      <Kpi label="Em aberto" value="R$ 3,1 mil" />
      <Kpi label="Inadimplência" value="2,1%" tone="wait" />
    </div>
    {[
      ["Pix", 0.58],
      ["Cartão", 0.27],
      ["Dinheiro e transferência", 0.15],
    ].map(([name, value]) => (
      <div key={name as string} className="lp-x-pack" data-in>
        <Who name={name as string} sub="como recebeu" />
        <Pill tone="muted">{Math.round((value as number) * 100)}%</Pill>
        <Bar value={value as number} />
      </div>
    ))}
  </Window>
);

const OnlineScreen = (
  <Window title="Agendamento online" meta="novembro" tabs={TABS} active={4} actions={<Pill tone="new">novo</Pill>}>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Visitas" value="412" />
      <Kpi label="Pedidos" value="38" />
      <Kpi label="Resposta" value="42 min" note="em média" />
    </div>
    <div className="lp-x-funnel" data-in>
      {[
        ["Visitas", 100],
        ["Visitantes", 74],
        ["Pedidos", 34],
        ["Aprovados", 28],
      ].map(([label, value]) => (
        <span key={label as string} style={{ width: `${value}%` }}>
          {label}
        </span>
      ))}
    </div>
  </Window>
);

export const RELATORIOS: ModuleSpec = {
  slug: "relatorios",
  name: "Relatórios",
  title: ["O consultório", "em números."],
  lead:
    "Indicadores do mês comparados ao anterior, atendimentos, pacientes, dinheiro e o caminho de quem chega pelo agendamento online. Em PDF ou CSV quando precisar.",
  hero: {
    photo: { src: "/landing/fotos/mesa-trabalho.webp", alt: "Notebook, caderno e café sobre a mesa de trabalho" },
    screen: IndicadoresScreen,
    floats: [
      <Window key="kpi" title="Comparecimento" actions={<Pill>+3 pontos</Pill>}>
        <b className="lp-x-big">92%</b>
        <Who name="Novembro" sub="contra 89% em outubro" />
      </Window>,
      <Window key="export" title="Exportar" actions={<Pill tone="dark">PDF</Pill>}>
        <Who name="Relatório de novembro" sub="PDF ou CSV" />
      </Window>,
    ],
  },
  stats: [
    { value: 5, label: "relatórios em abas" },
    { value: 2, label: "formatos: PDF e CSV" },
    { value: 6, label: "meses de tendência" },
  ],
  pains: {
    photo: { src: "/landing/fotos/notebook-sorriso.webp", alt: "Mulher sorri olhando para o notebook" },
    title: ["Decidir com", "dado, não com palpite."],
    items: [
      { before: "Não saber quanto entrou no mês", after: "Recebido, em aberto e inadimplência, com o mês anterior." },
      { before: "Perceber tarde que as faltas subiram", after: "Comparecimento por profissional e por período." },
      { before: "Montar planilha para o contador", after: "Exportação em PDF e CSV do período que quiser." },
    ],
  },
  tabs: [
    {
      id: "indicadores",
      label: "Indicadores",
      title: "O mês contra o anterior, num painel",
      text: "Sessões, comparecimento e receita, com a tendência dos últimos meses e o desempenho de cada profissional.",
      points: ["Mês contra mês", "Por profissional", "Tendência de 6 meses"],
      screen: IndicadoresScreen,
    },
    {
      id: "atendimentos",
      label: "Atendimentos",
      title: "Realizadas, faltas e cancelamentos",
      text: "O que aconteceu na agenda do período, presencial e online, por profissional.",
      points: ["Faltas e cancelamentos", "Presencial e online", "Por profissional"],
      screen: AtendimentosScreen,
    },
    {
      id: "pacientes",
      label: "Pacientes",
      title: "Quem chegou, quem está ativo e quem sumiu",
      text: "Novos pacientes, ativos, os que estão sem retorno e como chegaram até a clínica.",
      points: ["Novos e ativos", "Sem retorno há um tempo", "Origem dos pacientes"],
      screen: PacientesScreen,
    },
    {
      id: "financeiro",
      label: "Financeiro",
      title: "Recebido, em aberto e como pagaram",
      text: "O dinheiro do período por forma de pagamento, com a inadimplência e o que ainda está em aberto.",
      points: ["Por forma de pagamento", "Inadimplência", "Exportação para o contador"],
      screen: FinanceiroScreen,
    },
    {
      id: "agendamento-online",
      label: "Agendamento online",
      title: "Da visita à sessão marcada",
      text: "Quantas pessoas abriram a página, quantas pediram horário, quantas viraram sessão e quanto tempo a equipe leva para responder.",
      points: ["Visitas sem guardar IP", "Conversão em pedidos", "Tempo de resposta"],
      screen: OnlineScreen,
      isNew: true,
    },
  ],
  links: [
    { module: "Agenda", slug: "agenda", text: "Ocupação, faltas e agendamento online." },
    { module: "Financeiro", slug: "financeiro", text: "Receita, inadimplência e formas de pagamento." },
    { module: "Comunicações", slug: "comunicacoes", text: "Entregas e respostas dos lembretes." },
    { module: "Lia", slug: "lia", text: "Escreve o relatório do mês com números reais." },
  ],
  access: {
    owner: { level: "all", text: "Vê os relatórios de toda a clínica." },
    admin: { level: "all", text: "Vê os relatórios de toda a clínica." },
    therapist: { level: "own", text: "Vê só os próprios números." },
    receptionist: { level: "none", text: "Não acessa relatórios." },
    finance: { level: "all", text: "Vê e exporta os relatórios." },
    viewer: { level: "view", text: "Vê, sem exportar." },
  },
  faq: [
    { q: "Dá para exportar?", a: "Sim, em PDF e CSV, do período que você escolher." },
    { q: "Cada terapeuta vê os números da clínica?", a: "Não. Quem atende vê só os próprios números; a gestão vê a clínica inteira." },
    { q: "O relatório de agendamento online guarda quem visitou?", a: "Não. Conta as visitas sem guardar IP nem navegador." },
  ],
  next: { slug: "comunicacoes", name: "Comunicações" },
};
