import type { ModuleSpec } from "./types";
import { Bar, Buttons, Cursor, Kpi, Pill, Row, Who, Window } from "./ui";

/* Todos os nomes e valores são fictícios. */

const TABS = ["A receber", "A pagar", "Mensalidades", "Repasses", "Notas fiscais"];

const ReceberScreen = (
  <Window title="A receber" meta="dez/2026" tabs={TABS} active={0} actions={<Pill tone="dark">Cobrar agora</Pill>}>
    <div className="lp-x-kpis" data-in>
      <Kpi label="Recebido" value="R$ 8.420" tone="ok" />
      <Kpi label="A receber" value="R$ 2.160" />
      <Kpi label="Vencido" value="R$ 320" tone="bad" />
    </div>
    {[
      ["Aurora P. · sessão 7 dez", "Pix · pago hoje", "Pago", "ok", "R$ 180"],
      ["Benício P. · sessão 8 dez", "link enviado por WhatsApp", "Aguardando", "wait", "R$ 160"],
      ["Gil P. · sessão 1 dez", "venceu há 3 dias · lembrete enviado", "Vencido", "bad", "R$ 160"],
    ].map(([name, sub, status, tone, value]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <b className="lp-x-money">{value}</b>
        <Pill tone={tone as "ok" | "wait" | "bad"}>{status}</Pill>
      </Row>
    ))}
    <Cursor x="90%" y="9%" />
  </Window>
);

const PagarScreen = (
  <Window title="A pagar" meta="dez/2026" tabs={TABS} active={1} actions={<Pill tone="dark">+ Despesa</Pill>}>
    {[
      ["Aluguel da sala", "vence dia 10 · recorrente", "R$ 1.800", "wait", "Aberta"],
      ["Material de escritório", "pago em 2 dez", "R$ 140", "ok", "Paga"],
      ["Supervisão clínica", "vence dia 15", "R$ 350", "wait", "Aberta"],
      ["Assinatura do Elo", "pago em 1 dez", "R$ 99", "ok", "Paga"],
    ].map(([name, sub, value, tone, status]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <b className="lp-x-money">{value}</b>
        <Pill tone={tone as "ok" | "wait"}>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-split" data-in>
      <Kpi label="Saiu no mês" value="R$ 239" />
      <Kpi label="Ainda vai sair" value="R$ 2.150" />
    </div>
  </Window>
);

const MensalidadesScreen = (
  <Window title="Mensalidades" meta="6 ativas" tabs={TABS} active={2}>
    {[
      ["Celeste P.", "4 sessões por mês · dia 5", "R$ 640", "Em dia"],
      ["Flora P.", "pacote trimestral · dia 10", "R$ 600", "Em dia"],
      ["Hugo P.", "semanal · dia 15", "R$ 600", "Vence em 3 dias"],
    ].map(([name, sub, value, status]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <b className="lp-x-money">{value}</b>
        <Pill tone={status === "Em dia" ? "ok" : "wait"}>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-card" data-in>
      <b>A cobrança do mês nasce sozinha</b>
      <small>No dia combinado, com o link de pagamento e o lembrete</small>
    </div>
  </Window>
);

const RepassesScreen = (
  <Window title="Repasses" meta="nov/2026" tabs={TABS} active={3}>
    {[
      ["Otávio Horizonte", "38 sessões · 60% particular · 50% convênio", "R$ 3.840"],
      ["Ana Horizonte", "22 sessões · 60%", "R$ 2.112"],
    ].map(([name, sub, value]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <b className="lp-x-money">{value}</b>
        <Pill tone="wait">A conferir</Pill>
      </Row>
    ))}
    <div className="lp-x-card" data-in>
      <b>Regras por profissional, convênio, paciente ou tipo de atendimento</b>
      <Bar value={0.6} />
      <small>Só o que foi recebido entra no repasse</small>
    </div>
    <Buttons items={[["Conferir e fechar", true], ["Exportar"]]} />
  </Window>
);

const NotasScreen = (
  <Window title="Notas fiscais" meta="dez/2026" tabs={TABS} active={4}>
    {[
      ["NFS-e 128 · Aurora P.", "sessão 7 dez · R$ 180", "Nota emitida", "ok"],
      ["NFS-e 127 · Benício P.", "sessão 1 dez · R$ 160", "Nota emitida", "ok"],
      ["Celeste P.", "mensalidade dez · R$ 640", "Rascunho", "muted"],
    ].map(([name, sub, status, tone]) => (
      <Row key={name}>
        <span className="lp-x-file" aria-hidden="true">NF</span>
        <Who name={name} sub={sub} />
        <Pill tone={tone as "ok" | "muted"}>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-card is-accent" data-in>
      <b>Receita Saúde</b>
      <small>Os dados dos recibos do mês, prontos para o carnê-leão</small>
    </div>
  </Window>
);

export const FINANCEIRO: ModuleSpec = {
  slug: "financeiro",
  name: "Financeiro",
  title: ["O dinheiro do consultório,", "em ordem."],
  lead:
    "Cada sessão vira cobrança, com Pix ou cartão por link, lembrete de atraso e recibo. Mensalidades, despesas, repasses da equipe e notas fiscais no mesmo lugar.",
  hero: {
    photo: { src: "/landing/fotos/pagamento.webp", alt: "Pessoa paga aproximando o celular da maquininha" },
    screen: ReceberScreen,
    floats: [
      <Window key="pix" title="Pagamento recebido" actions={<Pill>Pix</Pill>}>
        <b className="lp-x-big">R$ 180,00</b>
        <Who name="Aurora P. · sessão 7 dez" sub="baixa automática" />
      </Window>,
      <Window key="recibo" title="Recibo" actions={<Pill tone="dark">PDF</Pill>}>
        <Who name="Recibo da sessão" sub="pronto para o Receita Saúde" />
      </Window>,
    ],
  },
  stats: [
    { value: 5, label: "abas no financeiro" },
    { value: 2, label: "formas no link: Pix e cartão" },
    { value: 4, label: "tipos de regra de repasse" },
  ],
  pains: {
    photo: { src: "/landing/fotos/gestao.webp", alt: "Mulher trabalha em pé diante do notebook" },
    title: ["Fim do caderno", "de cobranças."],
    items: [
      { before: "Cobrança anotada no caderno", after: "Cada sessão confirmada vira cobrança sozinha." },
      { before: "Correr atrás de quem atrasou", after: "Link de Pix ou cartão e lembrete de atraso automáticos." },
      { before: "Planilha para fechar o repasse", after: "Regras por profissional e convênio, só sobre o que foi recebido." },
      { before: "Recibo feito à mão no fim do mês", after: "Recibo da sessão e dados prontos para o Receita Saúde." },
    ],
  },
  tabs: [
    {
      id: "a-receber",
      label: "A receber",
      title: "O que entrou, o que falta e o que venceu",
      text: "As cobranças das sessões, pacotes e mensalidades, com Pix e cartão por link. O pagamento dá baixa sozinho e o atraso recebe lembrete.",
      points: ["Link de pagamento por WhatsApp", "Baixa automática", "Pagamento em parte e estorno"],
      screen: ReceberScreen,
    },
    {
      id: "a-pagar",
      label: "A pagar",
      title: "As despesas do consultório, com vencimento",
      text: "Aluguel, supervisão, material e o que mais sair, avulso ou recorrente. Você sabe o que já saiu e o que ainda vai sair no mês.",
      points: ["Despesas recorrentes", "Por categoria", "Estorno e cancelamento"],
      screen: PagarScreen,
    },
    {
      id: "mensalidades",
      label: "Mensalidades",
      title: "Quem paga por mês, cobrado no dia certo",
      text: "Combine o valor e o dia com o paciente. A cobrança do mês nasce sozinha, com o link de pagamento.",
      points: ["Valor e dia por paciente", "Cobrança gerada sozinha", "Link de pagamento junto"],
      screen: MensalidadesScreen,
    },
    {
      id: "repasses",
      label: "Repasses",
      title: "O repasse da equipe, sem planilha",
      text: "Regras por profissional, por convênio, por paciente ou por tipo de atendimento. O cálculo usa só o que foi recebido, e você confere antes de fechar.",
      points: ["Percentual ou valor fixo", "Convênio com regra própria", "Conferir antes de pagar"],
      screen: RepassesScreen,
    },
    {
      id: "notas-fiscais",
      label: "Notas fiscais",
      title: "Nota fiscal e Receita Saúde",
      text: "Emita a NFS-e das sessões e acompanhe as notas do mês. Para quem é pessoa física, os dados dos recibos saem prontos para o Receita Saúde.",
      points: ["NFS-e por sessão ou mensalidade", "Rascunho antes de emitir", "Dados para o Receita Saúde"],
      screen: NotasScreen,
    },
  ],
  links: [
    { module: "Agenda", slug: "agenda", text: "Sessão confirmada vira cobrança." },
    { module: "Comunicações", slug: "comunicacoes", text: "Link de pagamento e lembrete de atraso." },
    { module: "Relatórios", slug: "relatorios", text: "Receita, inadimplência e formas de pagamento." },
    { module: "Documentos", slug: "documentos", text: "Declarações com os dados da sessão." },
  ],
  access: {
    owner: { level: "all", text: "Vê e gerencia todo o financeiro." },
    admin: { level: "all", text: "Vê e gerencia todo o financeiro." },
    therapist: { level: "own", text: "Vê as cobranças dos próprios pacientes e o repasse." },
    receptionist: { level: "none", text: "Não acessa o financeiro." },
    finance: { level: "all", text: "Cobra, recebe e fecha repasses, sem abrir prontuário." },
    viewer: { level: "none", text: "Não acessa o financeiro." },
  },
  faq: [
    { q: "O paciente paga como?", a: "Por Pix ou cartão, num link de pagamento que vai por WhatsApp ou e-mail. A baixa é automática." },
    { q: "Atende convênio?", a: "Você cadastra os convênios aceitos, o valor por tipo de atendimento e a regra de repasse de cada um." },
    { q: "Ajuda com o carnê-leão?", a: "Para quem atende como pessoa física, os dados dos recibos do mês saem prontos para o Receita Saúde." },
  ],
  next: { slug: "relatorios", name: "Relatórios" },
};
