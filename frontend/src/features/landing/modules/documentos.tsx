import type { ModuleSpec } from "./types";
import { Buttons, Cursor, Kpi, Pill, Row, Who, Window } from "./ui";

/* Todos os nomes, números e textos são fictícios. */

const TABS = ["Modelos", "Emitidos", "Modelos de evolução"];

const ModelosScreen = (
  <Window title="Modelos" meta="12 modelos" tabs={TABS} active={0} actions={<Pill tone="dark">+ Novo modelo</Pill>}>
    <div className="lp-x-grid" data-in>
      {[
        ["Declaração", "Comparecimento"],
        ["Atestado", "Acompanhamento"],
        ["Relatório", "Psicológico"],
        ["Encaminhamento", "Para outro profissional"],
        ["Termo de consentimento", "Atendimento online"],
        ["Outro", "Contrato terapêutico"],
      ].map(([kind, name]) => (
        <span key={kind} className="lp-x-doc">
          <small>{kind}</small>
          <b>{name}</b>
        </span>
      ))}
    </div>
    <div className="lp-x-card" data-in>
      <b>Campos que se preenchem sozinhos</b>
      <small>{"{paciente} · {data da sessão} · {profissional} · {registro}"}</small>
    </div>
  </Window>
);

const EmitidosScreen = (
  <Window title="Emitidos" meta="dez/2026" tabs={TABS} active={1}>
    {[
      ["Nº 0041 · Declaração de comparecimento", "Aurora P. · 7 dez · Helena H.", "Emitido"],
      ["Nº 0040 · Termo de consentimento", "Benício P. · 5 dez · Otávio H.", "Emitido"],
      ["Nº 0039 · Encaminhamento", "Dario P. · 2 dez · Otávio H.", "Emitido"],
      ["Nº 0038 · Atestado de acompanhamento", "Celeste P. · 1 dez · Helena H.", "Arquivado"],
    ].map(([name, sub, status]) => (
      <Row key={name}>
        <span className="lp-x-file" aria-hidden="true">PDF</span>
        <Who name={name} sub={sub} />
        <Pill tone={status === "Emitido" ? "ok" : "muted"}>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-split" data-in>
      <Kpi label="Emitidos no mês" value="41" />
      <Kpi label="Numeração" value="contínua" />
    </div>
  </Window>
);

const EvolucaoScreen = (
  <Window title="Modelos de evolução" tabs={TABS} active={2} actions={<Pill tone="dark">+ Novo</Pill>}>
    {[
      ["Sessão individual", "Demanda · Intervenção · Combinados"],
      ["Primeira consulta", "Queixa · História · Expectativas"],
      ["Casal", "Demanda de cada um · Dinâmica · Tarefas"],
    ].map(([name, sub]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill tone="muted">modelo</Pill>
      </Row>
    ))}
    <div className="lp-x-note" data-in>
      <span className="lp-x-note-h">
        <b>Sessão individual</b>
        <Pill>em uso</Pill>
      </span>
      <p>
        <b>Demanda:</b> ______ <br />
        <b>Intervenção:</b> ______ <br />
        <b>Combinados:</b> ______
      </p>
    </div>
    <Cursor x="74%" y="12%" />
  </Window>
);

export const DOCUMENTOS: ModuleSpec = {
  slug: "documentos",
  name: "Documentos",
  title: ["Declarações e relatórios", "em segundos."],
  lead:
    "Modelos da clínica com os dados do paciente preenchidos sozinhos, numeração contínua, histórico de tudo o que foi emitido e os modelos de evolução do prontuário.",
  hero: {
    photo: { src: "/landing/fotos/caderno.webp", alt: "Mesa com caderno, caneta, café e uma vela acesa" },
    screen: (
      <Window title="Emitidos" meta="dez/2026" tabs={TABS} active={1}>
        <Row>
          <span className="lp-x-file" aria-hidden="true">PDF</span>
          <Who name="Nº 0041 · Declaração" sub="Aurora P. · 7 dez" />
          <Pill>Emitido</Pill>
        </Row>
        <Row>
          <span className="lp-x-file" aria-hidden="true">PDF</span>
          <Who name="Nº 0040 · Termo de consentimento" sub="Benício P. · 5 dez" />
          <Pill>Emitido</Pill>
        </Row>
      </Window>
    ),
    floats: [
      <Window key="campos" title="Preenchido sozinho" actions={<Pill tone="new">novo</Pill>}>
        <Who name="{paciente} → Aurora Paciente" sub="{data} → 7 de dezembro de 2026" />
      </Window>,
      <Window key="pdf" title="Declaração Nº 0041" actions={<Pill>PDF</Pill>}>
        <Buttons items={[["Baixar", true], ["Enviar link"]]} />
      </Window>,
    ],
  },
  stats: [
    { value: 3, label: "abas: modelos, emitidos e evolução" },
    { value: 6, label: "tipos de documento" },
    { value: 1, label: "clique para emitir" },
  ],
  pains: {
    photo: { src: "/landing/fotos/mesa-trabalho.webp", alt: "Mesa de trabalho com notebook, caderno e celular" },
    title: ["Chega de copiar", "e colar."],
    items: [
      { before: "Declaração feita no editor de texto", after: "Modelo da clínica com os dados preenchidos sozinhos." },
      { before: "Documento sem número nem controle", after: "Numeração contínua e histórico de tudo o que saiu." },
      { before: "Evolução cada vez num formato", after: "Modelos de evolução que o prontuário usa." },
    ],
  },
  tabs: [
    {
      id: "modelos",
      label: "Modelos",
      title: "Os modelos da clínica, com campos automáticos",
      text: "Declarações, atestados, relatórios, encaminhamentos, termos de consentimento e outros. Os campos do paciente, da sessão e do profissional se preenchem sozinhos.",
      points: ["Seis tipos de documento", "Campos automáticos", "Com a logo da clínica"],
      screen: ModelosScreen,
    },
    {
      id: "emitidos",
      label: "Emitidos",
      title: "Tudo o que foi emitido, com número",
      text: "Cada documento ganha número, data e o profissional que emitiu. Dá para baixar de novo, arquivar e mandar ao paciente por um link pessoal.",
      points: ["Numeração contínua", "Baixar de novo em PDF", "Arquivar sem apagar"],
      screen: EmitidosScreen,
    },
    {
      id: "modelos-de-evolucao",
      label: "Modelos de evolução",
      title: "A estrutura das suas evoluções",
      text: "Crie a estrutura que você usa em cada tipo de atendimento. No prontuário, a evolução já começa com ela.",
      points: ["Um modelo por tipo de sessão", "Usado direto no prontuário", "Editável a qualquer hora"],
      screen: EvolucaoScreen,
    },
  ],
  links: [
    { module: "Prontuário", slug: "prontuario", text: "Os modelos de evolução abrem no prontuário." },
    { module: "Financeiro", slug: "financeiro", text: "Recibos e Receita Saúde ficam no financeiro." },
    { module: "Comunicações", slug: "comunicacoes", text: "O link do documento vai por WhatsApp ou e-mail." },
    { module: "Lia", slug: "lia", text: "Rascunha o texto de declarações e contratos." },
  ],
  access: {
    owner: { level: "all", text: "Cria modelos e emite para toda a clínica." },
    admin: { level: "all", text: "Cria modelos e emite para toda a clínica." },
    therapist: { level: "own", text: "Emite para os próprios pacientes." },
    receptionist: { level: "none", text: "Não acessa documentos clínicos." },
    finance: { level: "none", text: "Não acessa documentos clínicos." },
    viewer: { level: "view", text: "Consulta os modelos, sem os emitidos." },
  },
  faq: [
    { q: "Os documentos saem com a marca da clínica?", a: "Sim. A logo e os dados da clínica entram no documento, conforme as Configurações." },
    { q: "O documento emitido pode ser alterado?", a: "Não. Ele fica como foi emitido. Para corrigir, emita outro; o anterior pode ser arquivado." },
    { q: "Dá para enviar ao paciente?", a: "Sim, por um link pessoal, ou baixe o PDF." },
  ],
  next: { slug: "formularios", name: "Formulários" },
};
