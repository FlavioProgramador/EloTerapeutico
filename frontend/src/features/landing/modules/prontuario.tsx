import type { ModuleSpec } from "./types";
import { Avatar, Bar, Buttons, Cursor, Kpi, Pill, Row, Who, Window } from "./ui";

/* Todos os nomes, datas e textos são fictícios. */

const TABS = ["Consultas", "Evoluções", "Plano terapêutico", "Arquivos", "Formulários", "Exportações"];

const Header = (
  <div className="lp-x-patient" data-in>
    <Avatar name="Aurora Paciente" tone={2} />
    <span className="lp-x-who">
      <b>Aurora Paciente</b>
      <small>34 anos · em acompanhamento desde mar/2025 · Helena H.</small>
    </span>
    <Pill tone="dark">acesso clínico</Pill>
  </div>
);

const ConsultasScreen = (
  <Window title="Prontuário" meta="Aurora P." tabs={TABS} active={0}>
    {Header}
    {[
      ["seg, 7 dez · 09:00", "Sessão 32 · presencial", "Realizada", "ok"],
      ["seg, 30 nov · 09:00", "Sessão 31 · presencial", "Realizada", "ok"],
      ["seg, 23 nov · 09:00", "Sessão 30 · online", "Faltou", "bad"],
      ["seg, 14 dez · 09:00", "Sessão 33 · presencial", "Agendada", "wait"],
    ].map(([when, sub, status, tone]) => (
      <Row key={when}>
        <Who name={when} sub={sub} />
        <Pill tone={tone as "ok" | "bad" | "wait"}>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-split" data-in>
      <Kpi label="Comparecimento" value="94%" note="últimos 6 meses" />
      <Kpi label="Sessões" value="32" note="desde mar/2025" />
    </div>
  </Window>
);

const EvolucoesScreen = (
  <Window title="Evoluções" meta="Aurora P." tabs={TABS} active={1} actions={<Pill tone="dark">+ Nova evolução</Pill>}>
    <div className="lp-x-note" data-in>
      <span className="lp-x-note-h">
        <b>Sessão 32 · 7 dez</b>
        <Pill>salva</Pill>
      </span>
      <p>Relata semana mais estável e retomada das caminhadas. Trabalhamos a rotina de sono e combinamos um registro diário.</p>
      <span className="lp-x-lines" aria-hidden="true">
        <i style={{ width: "92%" }} />
        <i style={{ width: "74%" }} />
      </span>
    </div>
    <div className="lp-x-note is-muted" data-in>
      <span className="lp-x-note-h">
        <b>Sessão 31 · 30 nov</b>
        <Pill tone="muted">1 anexo</Pill>
      </span>
      <p>Chegou com o registro preenchido. Revisamos os combinados da semana anterior.</p>
    </div>
    <div className="lp-x-card" data-in>
      <b>Modelo de evolução</b>
      <small>Demanda · Intervenção · Combinados · Próximos passos</small>
    </div>
    <Cursor x="80%" y="10%" />
  </Window>
);

const PlanoScreen = (
  <Window title="Plano terapêutico" meta="revisado em nov" tabs={TABS} active={2}>
    {[
      ["Regular a rotina de sono", "Registro diário · 4 de 6 semanas", 0.66],
      ["Retomar atividade física", "Caminhada 3x por semana", 0.8],
      ["Organizar a volta ao trabalho", "Conversa com a liderança", 0.3],
    ].map(([goal, sub, value]) => (
      <div key={goal as string} className="lp-x-pack" data-in>
        <Who name={goal as string} sub={sub as string} />
        <Pill tone={(value as number) > 0.6 ? "ok" : "wait"}>{Math.round((value as number) * 100)}%</Pill>
        <Bar value={value as number} tone="ok" />
      </div>
    ))}
    <div className="lp-x-card" data-in>
      <b>Escalas aplicadas</b>
      <small>Pontuação calculada e guardada com a data de cada aplicação</small>
      <span className="lp-x-spark" aria-hidden="true">
        {[60, 52, 47, 40, 33, 28].map((value, index) => (
          <i key={index} style={{ height: `${value}%` }} />
        ))}
      </span>
    </div>
  </Window>
);

const ArquivosScreen = (
  <Window title="Arquivos" meta="Aurora P." tabs={TABS} active={3} actions={<Pill tone="dark">Enviar arquivo</Pill>}>
    {[
      ["Encaminhamento do clínico.pdf", "PDF · 240 KB · 12 out", "verificado"],
      ["Registro de sono, semana 4.jpg", "Imagem · 1,1 MB · 30 nov", "verificado"],
      ["Contrato terapêutico.pdf", "PDF · 180 KB · mar/2025", "verificado"],
    ].map(([name, sub, status]) => (
      <Row key={name}>
        <span className="lp-x-file" aria-hidden="true">{name.endsWith("jpg") ? "IMG" : "PDF"}</span>
        <Who name={name} sub={sub} />
        <Pill>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-drop" data-in>
      Arraste arquivos aqui · verificados antes de entrar no prontuário
    </div>
  </Window>
);

const FormulariosScreen = (
  <Window title="Formulários" meta="Aurora P." tabs={TABS} active={4} actions={<Pill tone="dark">Enviar formulário</Pill>}>
    {[
      ["Primeira consulta (rápida)", "respondido em 2 mar · 15 perguntas", "Respondido", "ok"],
      ["Como foi a sua semana?", "enviado ontem · link pessoal", "Aguardando", "wait"],
    ].map(([name, sub, status, tone]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill tone={tone as "ok" | "wait"}>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-qa" data-in>
      <small>Como está o seu sono?</small>
      <b>Mais ou menos: acorda duas vezes por noite</b>
      <small>O que você espera da terapia?</small>
      <b>Entender a ansiedade antes das reuniões</b>
    </div>
  </Window>
);

const ExportacoesScreen = (
  <Window title="Exportações" tabs={TABS} active={5}>
    <div className="lp-x-card" data-in>
      <b>Prontuário completo em PDF</b>
      <small>Evoluções, plano, escalas e anexos, com a data de cada registro</small>
      <Buttons items={[["Gerar PDF", true], ["Escolher período"]]} />
    </div>
    {[
      ["Prontuário completo · Aurora P.", "gerado hoje · 38 páginas", "Pronto"],
      ["Evoluções de nov · Aurora P.", "gerado em 1 dez · 6 páginas", "Pronto"],
    ].map(([name, sub, status]) => (
      <Row key={name}>
        <span className="lp-x-file" aria-hidden="true">PDF</span>
        <Who name={name} sub={sub} />
        <Pill>{status}</Pill>
      </Row>
    ))}
    <div className="lp-x-card is-accent" data-in>
      <b>Cada exportação fica registrada</b>
      <small>Quem gerou, quando e de qual paciente</small>
    </div>
    <Cursor x="22%" y="26%" />
  </Window>
);

export const PRONTUARIO: ModuleSpec = {
  slug: "prontuario",
  name: "Prontuário",
  title: ["O cuidado registrado,", "do jeito certo."],
  lead:
    "Consultas, evoluções, plano terapêutico, escalas, arquivos e formulários do paciente numa linha do tempo. Só quem atende abre, e tudo fica cifrado.",
  hero: {
    photo: { src: "/landing/fotos/sessao-conversa.webp", alt: "Terapeuta conversa com uma jovem paciente no consultório" },
    screen: (
      <Window title="Prontuário" meta="Aurora P." tabs={TABS.slice(0, 4)} active={1}>
        {Header}
        <div className="lp-x-note" data-in>
          <span className="lp-x-note-h">
            <b>Sessão 32 · 7 dez</b>
            <Pill>salva</Pill>
          </span>
          <p>Relata semana mais estável e retomada das caminhadas.</p>
        </div>
      </Window>
    ),
    floats: [
      <Window key="meta" title="Meta do plano" actions={<Pill>66%</Pill>}>
        <Who name="Regular a rotina de sono" sub="4 de 6 semanas" />
        <Bar value={0.66} tone="ok" />
      </Window>,
      <Window key="sigilo" title="Sigilo" actions={<Pill tone="dark">cifrado</Pill>}>
        <Who name="Só quem atende abre" sub="Recepção e financeiro não veem" />
      </Window>,
    ],
  },
  stats: [
    { value: 6, label: "abas no prontuário" },
    { value: 1, label: "linha do tempo por paciente" },
    { value: 0, label: "acessos da recepção ao conteúdo clínico" },
  ],
  pains: {
    photo: { src: "/landing/fotos/maos.webp", alt: "Duas pessoas de mãos dadas sobre a mesa" },
    title: ["Menos papel,", "mais escuta."],
    items: [
      { before: "Anotações espalhadas em cadernos", after: "Cada evolução fica na data da sessão, com modelo próprio." },
      { before: "Plano de tratamento esquecido na gaveta", after: "Metas com progresso, revisadas junto com o paciente." },
      { before: "Exames e encaminhamentos perdidos no e-mail", after: "Arquivos no prontuário, verificados antes de entrar." },
      { before: "Montar o prontuário quando o paciente pede", after: "PDF completo em um clique, com registro de quem gerou." },
    ],
  },
  tabs: [
    {
      id: "consultas",
      label: "Consultas",
      title: "Todas as sessões do paciente, numa lista só",
      text: "Realizadas, faltas, remarcações e as próximas, com o comparecimento calculado. Abrir uma sessão leva direto à evolução daquele dia.",
      points: ["Comparecimento por período", "Faltas e remarcações à vista", "Atalho para a evolução da sessão"],
      screen: ConsultasScreen,
    },
    {
      id: "evolucoes",
      label: "Evoluções",
      title: "A evolução da sessão, com o seu modelo",
      text: "Escreva livre ou a partir de um modelo de evolução. Anexe arquivos e siga a linha do tempo de cada paciente.",
      points: ["Modelos de evolução da clínica", "Anexos na própria evolução", "Linha do tempo por data"],
      screen: EvolucoesScreen,
    },
    {
      id: "plano",
      label: "Plano terapêutico",
      title: "Metas com progresso e escalas com histórico",
      text: "Metas e intervenções combinadas, com o quanto já andou. As escalas aplicadas guardam a pontuação de cada data para ver a evolução.",
      points: ["Metas com progresso", "Escalas com pontuação calculada", "Revisão com data"],
      screen: PlanoScreen,
    },
    {
      id: "arquivos",
      label: "Arquivos",
      title: "Documentos e imagens no lugar certo",
      text: "Encaminhamentos, exames e registros do paciente ficam no prontuário. Todo arquivo é verificado antes de ser liberado.",
      points: ["Arraste e solte", "Verificação antes de liberar", "Só quem atende abre"],
      screen: ArquivosScreen,
    },
    {
      id: "formularios",
      label: "Formulários",
      title: "As respostas do paciente, sem redigitar",
      text: "Anamnese e questionários enviados por link voltam direto para cá, com a data da resposta. Dá para reenviar ou mandar outro.",
      points: ["Enviar pelo próprio prontuário", "Resposta com data e hora", "Escalas com pontuação"],
      screen: FormulariosScreen,
    },
    {
      id: "exportacoes",
      label: "Exportações",
      title: "O prontuário em PDF quando precisar",
      text: "Completo ou por período, para entregar ao paciente ou guardar. Cada exportação fica registrada na auditoria.",
      points: ["Completo ou por período", "Com anexos e escalas", "Registrado na auditoria"],
      screen: ExportacoesScreen,
    },
  ],
  links: [
    { module: "Agenda", slug: "agenda", text: "A sessão realizada abre a evolução do dia." },
    { module: "Formulários", slug: "formularios", text: "As respostas entram no prontuário sozinhas." },
    { module: "Documentos", slug: "documentos", text: "Declarações e relatórios saem com os dados do paciente." },
    { module: "Lia", slug: "lia", text: "Ajuda a organizar anotações, sem diagnosticar." },
  ],
  access: {
    owner: { level: "all", text: "Abre o prontuário de toda a clínica." },
    admin: { level: "all", text: "Abre o prontuário de toda a clínica." },
    therapist: { level: "own", text: "Abre só os prontuários dos próprios pacientes." },
    receptionist: { level: "none", text: "Não abre prontuário." },
    finance: { level: "none", text: "Não abre prontuário." },
    viewer: { level: "none", text: "Não abre prontuário." },
  },
  faq: [
    { q: "O prontuário é cifrado?", a: "Sim. Os textos clínicos ficam cifrados no banco, e só quem tem acesso pelo cargo consegue abrir." },
    { q: "Posso usar o meu modelo de evolução?", a: "Pode. Crie modelos em Documentos e escolha o modelo ao escrever a evolução." },
    { q: "Como entrego o prontuário ao paciente?", a: "Em Exportações, gere o PDF completo ou de um período. A exportação fica registrada." },
  ],
  next: { slug: "documentos", name: "Documentos" },
};
