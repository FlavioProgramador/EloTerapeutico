import type { ModuleSpec } from "./types";
import { Bar, Buttons, Cursor, Pill, Row, Who, Window } from "./ui";

/* Todos os nomes e respostas são fictícios. */

const TABS = ["Em uso", "Editor", "Prévia", "Enviar"];

function Phone({ step, total, question, options, chosen }: { step: number; total: number; question: string; options: string[]; chosen: number }) {
  return (
    <div className="lp-x-phone" data-in>
      <span className="lp-x-phone-top">
        <small>Clínica Horizonte</small>
        <small>
          {step} de {total}
        </small>
      </span>
      <Bar value={step / total} tone="ink" />
      <b>{question}</b>
      {options.map((option, index) => (
        <span key={option} className={index === chosen ? "lp-x-opt is-on" : "lp-x-opt"}>
          {option}
        </span>
      ))}
      <span className="lp-x-phone-foot">
        <small>Voltar</small>
        <span className="lp-x-btns">
          <span className="is-primary">Continuar</span>
        </span>
      </span>
    </div>
  );
}

const ListaScreen = (
  <Window title="Formulários" meta="8 em uso" tabs={TABS} active={0} actions={<Pill tone="dark">Usar modelo</Pill>}>
    {[
      ["Primeira consulta (rápida)", "Anamnese · 15 perguntas", "3", "12"],
      ["Como foi a sua semana?", "Questionário · 6 perguntas", "5", "48"],
      ["Primeira consulta: criança", "Anamnese · 22 perguntas", "1", "4"],
    ].map(([name, sub, wait, done]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <span className="lp-x-count">
          <b className="is-wait">{wait}</b>
          <small>aguardando</small>
        </span>
        <span className="lp-x-count">
          <b className="is-ok">{done}</b>
          <small>respondidos</small>
        </span>
      </Row>
    ))}
    <Cursor x="88%" y="10%" />
  </Window>
);

const EditorScreen = (
  <Window title="Editor" meta="Como foi a sua semana?" tabs={TABS} active={1}>
    {[
      ["Como foi o seu sono?", "Escolha única · obrigatória"],
      ["De 0 a 10, como está a ansiedade?", "Escala · 0 a 10"],
      ["O que mais pesou na semana?", "Várias escolhas"],
      ["Quer contar algo antes da sessão?", "Texto longo"],
    ].map(([name, sub], index) => (
      <Row key={name}>
        <span className="lp-x-n">{index + 1}</span>
        <Who name={name} sub={sub} />
        <Pill tone="muted">arrastar</Pill>
      </Row>
    ))}
    <div className="lp-x-card is-accent" data-in>
      <b>Editar não apaga respostas</b>
      <small>Mudar uma pergunta já respondida cria uma nova; a antiga fica no prontuário.</small>
    </div>
  </Window>
);

const PreviaScreen = (
  <Window title="Como o paciente vê" tabs={TABS} active={2}>
    <div className="lp-x-phones">
      <Phone step={3} total={6} question="Como foi o seu sono?" options={["Bem", "Mais ou menos", "Mal"]} chosen={1} />
      <Phone step={4} total={6} question="De 0 a 10, como está a ansiedade?" options={["0 · 1 · 2 · 3 · 4 · 5", "6 · 7 · 8 · 9 · 10"]} chosen={0} />
    </div>
  </Window>
);

const EnviarScreen = (
  <Window title="Enviar formulário" tabs={TABS} active={3}>
    <div className="lp-x-card" data-in>
      <b>Para quem?</b>
      <small>Aurora P. · Benício P. · Celeste P.</small>
    </div>
    <div className="lp-x-card" data-in>
      <b>Link pessoal gerado</b>
      <span className="lp-x-code">https://elo.app/f/••••••••••••</span>
      <Buttons items={[["WhatsApp", true], ["E-mail"], ["Copiar"]]} />
    </div>
    <Row>
      <Who name="Lembrete se não responder" sub="Pelo mesmo canal, depois de um dia" />
      <Pill>ligado</Pill>
    </Row>
    <Cursor x="22%" y="66%" />
  </Window>
);

export const FORMULARIOS: ModuleSpec = {
  slug: "formularios",
  name: "Formulários",
  title: ["Uma pergunta", "por vez."],
  lead:
    "Anamneses, questionários e escalas por link. O paciente responde pelo celular, uma pergunta por tela, e as respostas entram no prontuário sem ninguém redigitar.",
  hero: {
    photo: { src: "/landing/fotos/paciente-celular.webp", alt: "Mulher sentada no sofá usando o celular" },
    screen: ListaScreen,
    floats: [
      <Phone key="phone" step={3} total={6} question="Como foi o seu sono?" options={["Bem", "Mais ou menos"]} chosen={1} />,
      <Window key="ok" title="Resposta recebida" actions={<Pill>agora</Pill>}>
        <Who name="Aurora P. respondeu" sub="Como foi a sua semana?" />
      </Window>,
    ],
  },
  stats: [
    { value: 1, label: "pergunta por tela no celular" },
    { value: 0, label: "senhas para o paciente responder" },
    { value: 3, label: "modelos prontos para começar" },
  ],
  pains: {
    photo: { src: "/landing/fotos/celular-notebook.webp", alt: "Pessoa usa o celular ao lado do notebook" },
    title: ["Anamnese sem", "papel nem retrabalho."],
    items: [
      { before: "Anamnese impressa e redigitada", after: "O paciente responde pelo link e cai no prontuário." },
      { before: "Formulário longo que ninguém termina", after: "Uma pergunta por tela, com progresso e rascunho salvo no aparelho." },
      { before: "Mudar o formulário e perder as respostas", after: "Editar preserva o que já foi respondido." },
    ],
  },
  tabs: [
    {
      id: "em-uso",
      label: "Em uso",
      title: "Quantos aguardam e quantos já responderam",
      text: "Cada formulário mostra os envios em aberto e as respostas recebidas. Comece por um modelo pronto ou crie o seu.",
      points: ["Modelos prontos", "Aguardando e respondidos", "Arquivar sem perder nada"],
      screen: ListaScreen,
    },
    {
      id: "editor",
      label: "Editor",
      title: "Monte o formulário arrastando as perguntas",
      text: "Escolha única, várias escolhas, escala, texto, data e número. Ajuste a ordem arrastando e marque o que é obrigatório.",
      points: ["Sete tipos de pergunta", "Arrastar para ordenar", "Respostas preservadas ao editar"],
      screen: EditorScreen,
      isNew: true,
    },
    {
      id: "previa",
      label: "Prévia",
      title: "Veja exatamente o que o paciente vê",
      text: "A prévia é a própria tela do paciente: dá para responder, avançar e revisar, sem enviar nada.",
      points: ["Uma pergunta por tela", "Avança sozinho nas escolhas", "Revisão antes de enviar"],
      screen: PreviaScreen,
      isNew: true,
    },
    {
      id: "enviar",
      label: "Enviar",
      title: "Um link pessoal, por WhatsApp ou e-mail",
      text: "O paciente responde sem criar conta. O link é pessoal, vale por um tempo e serve para uma resposta só.",
      points: ["Sem senha para o paciente", "Link pessoal e com prazo", "Lembrete se não responder"],
      screen: EnviarScreen,
    },
  ],
  links: [
    { module: "Prontuário", slug: "prontuario", text: "As respostas entram no prontuário sozinhas." },
    { module: "Comunicações", slug: "comunicacoes", text: "O link vai por WhatsApp ou e-mail." },
    { module: "Agenda", slug: "agenda", text: "Mande a anamnese ao confirmar a primeira sessão." },
    { module: "Relatórios", slug: "relatorios", text: "Escalas aplicadas ao longo do tempo." },
  ],
  access: {
    owner: { level: "all", text: "Cria formulários e vê as respostas." },
    admin: { level: "all", text: "Cria formulários e vê as respostas." },
    therapist: { level: "own", text: "Envia e lê as respostas dos próprios pacientes." },
    receptionist: { level: "none", text: "Não acessa formulários." },
    finance: { level: "none", text: "Não acessa formulários." },
    viewer: { level: "view", text: "Vê os formulários, sem as respostas clínicas." },
  },
  faq: [
    { q: "O paciente precisa de senha?", a: "Não. Ele recebe um link pessoal, que vale por um tempo e serve para uma resposta." },
    { q: "E se ele parar no meio?", a: "O rascunho fica salvo no próprio celular dele. Ao abrir de novo, continua de onde parou." },
    { q: "Posso mudar o formulário depois de enviado?", a: "Pode. Quem já respondeu mantém as respostas; quem ainda vai responder vê a versão nova." },
  ],
  next: { slug: "financeiro", name: "Financeiro" },
};
