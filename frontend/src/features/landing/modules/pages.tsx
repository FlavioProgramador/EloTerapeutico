"use client";

import Link from "next/link";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Bell,
  CalendarCheck,
  CreditCard,
  Database,
  Download,
  Eye,
  FileCheck2,
  FileText,
  Fingerprint,
  HeartHandshake,
  KeyRound,
  Lock,
  MessageCircle,
  Receipt,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  UserCog,
  Users,
  Video,
} from "lucide-react";

import { gsap, prefersReducedMotion } from "@/lib/motion/gsap";
import { cn } from "@/lib/utils";

import { MODULES } from ".";
import { BeforeAfter, FaqBlock, FeatureMosaic, HeroBlock, PageShell, PhotoBand, StepStory } from "./blocks";
import { fillRows } from "./grid";
import { useRevealOnView } from "./reveal";
import { LEVEL_LABELS, ROLE_LABELS, type RoleKey } from "./types";
import { Avatar, Bar, Buttons, Kpi, Pill, Row, Who, Window } from "./ui";

/* Telas e dados fictícios. */

const PHOTO = (src: string, alt: string) => ({ src: `/landing/fotos/${src}.webp`, alt });

// ---------------------------------------------------------------------------- módulos

const ROLES = Object.keys(ROLE_LABELS) as RoleKey[];
const TINTS = ["sage", "sand", "lilac", "mint", "clay", "sky", "sand", "ink"] as const;
// Os dois primeiros lugares são largos; o resto fecha as linhas sozinho.
const HUB_SPANS = fillRows([2, 1, 1, 2, 2, 1, 1, 2]);
// Quem tem mais acesso aparece primeiro; sem acesso vai para o fim.
const LEVEL_ORDER = { all: 0, own: 1, view: 2, none: 3 } as const;

/** Leva cada cartão da posição antiga à nova (técnica FLIP), sem pular. */
function useCardShuffle(grid: React.RefObject<HTMLDivElement | null>, key: string) {
  const before = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const node = grid.current;
    const previous = before.current;
    if (!node || previous.size === 0) return;
    before.current = new Map();
    node.querySelectorAll<HTMLElement>("[data-slug]").forEach((card, order) => {
      const from = previous.get(card.dataset.slug ?? "");
      if (!from) return;
      const to = card.getBoundingClientRect();
      gsap.killTweensOf(card);
      gsap.fromTo(
        card,
        { x: from.left - to.left, y: from.top - to.top, autoAlpha: 1 },
        { x: 0, y: 0, duration: 0.75, delay: order * 0.025, ease: "power3.inOut", clearProps: "transform" },
      );
    });
  }, [grid, key]);
  return () => {
    const node = grid.current;
    if (!node || prefersReducedMotion()) return;
    node.querySelectorAll<HTMLElement>("[data-slug]").forEach((card) => {
      before.current.set(card.dataset.slug ?? "", card.getBoundingClientRect());
    });
  };
}

/** Página geral: os oito módulos e o que cada cargo vê. */
export function ModulesHubPage() {
  const root = useRef<HTMLElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [role, setRole] = useState<RoleKey>("owner");
  // Os cartões já começam visíveis; a entrada só acontece quando a lista aparece.
  useRevealOnView(root, ".lp-hub-grid", ".lp-hub-card");
  const remember = useCardShuffle(grid, role);
  const ordered = useMemo(
    () =>
      MODULES.map((spec, index) => ({ spec, index })).sort(
        (a, b) => LEVEL_ORDER[a.spec.access[role].level] - LEVEL_ORDER[b.spec.access[role].level] || a.index - b.index,
      ),
    [role],
  );
  const allowed = ordered.filter(({ spec }) => spec.access[role].level !== "none").length;
  return (
    <PageShell>
      <HeroBlock
        crumb={[["Início", "/"], ["Módulos"]]}
        title={["Oito módulos,", "um consultório."]}
        lead="Agenda, prontuário, documentos, formulários, financeiro, relatórios, comunicações e a Lia. Cada um tem a sua página, com todas as abas explicadas."
        photo={PHOTO("consultorio", "Consultório com duas poltronas e uma planta")}
        screen={MODULES[0].hero.screen}
        floats={[MODULES[4].hero.floats[0], MODULES[1].hero.floats[1]]}
        stats={[
          { value: 8, label: "módulos ligados entre si" },
          { value: 6, label: "cargos com permissões próprias" },
          { value: 0, label: "programas para instalar" },
        ]}
        secondary={["Ver os módulos", "#lista"]}
      />
      <section ref={root} className="lp-hub lp-wrap" id="lista" aria-labelledby="lp-hub-title">
        <div className="lp-head">
          <div>
            <span className="lp-label">Os módulos</span>
            <h2 id="lp-hub-title">
              Escolha um <span className="lp-serif">para conhecer.</span>
            </h2>
          </div>
          <div className="lp-hub-roles">
            <p>Veja o que cada pessoa da equipe enxerga:</p>
            <div className="lp-roles-switch" role="radiogroup" aria-label="Cargo">
              {ROLES.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={role === key}
                  onClick={() => {
                    if (key === role) return;
                    remember();
                    setRole(key);
                  }}
                >
                  {ROLE_LABELS[key]}
                </button>
              ))}
            </div>
            <p className="lp-hub-count" aria-live="polite">
              {ROLE_LABELS[role]}: {allowed} de {MODULES.length} módulos. Os liberados vêm primeiro.
            </p>
          </div>
        </div>
        <div className="lp-hub-grid" ref={grid}>
          {ordered.map(({ spec, index }, position) => {
            const span = HUB_SPANS[position];
            const access = spec.access[role];
            return (
              <Link
                key={spec.slug}
                data-slug={spec.slug}
                href={`/modulos/${spec.slug}`}
                className={cn("lp-hub-card", `is-${TINTS[index]}`, `span-${span}`, access.level === "none" && "is-off")}
              >
                <span className="lp-hub-top">
                  <span className="lp-label">{String(index + 1).padStart(2, "0")}</span>
                  <span className={cn("lp-role-level", `is-${access.level}`)}>{LEVEL_LABELS[access.level]}</span>
                </span>
                <h3>{spec.name}</h3>
                <p>{access.level === "none" ? access.text : spec.lead}</p>
                <span className="lp-hub-tabs">
                  {spec.tabs.map((tab) => (
                    <i key={tab.id}>{tab.label}</i>
                  ))}
                </span>
                <div className="lp-hub-screen" aria-hidden="true">
                  {spec.hero.floats[0]}
                </div>
                <span className="lp-feat-go" aria-hidden="true">
                  →
                </span>
              </Link>
            );
          })}
        </div>
      </section>
      <PhotoBand
        photo={PHOTO("sessao-conversa", "Terapeuta e paciente conversam no consultório")}
        kicker="Tudo ligado"
        text={["A sessão marcada na agenda é a mesma que vira evolução e cobrança.", "Nada é digitado duas vezes."]}
      />
    </PageShell>
  );
}

// ---------------------------------------------------------------------------- recursos

const ConvenioScreen = (
  <Window title="Convênios" meta="4 ativos" actions={<Pill tone="dark">+ Convênio</Pill>}>
    {[
      ["Saúde Bem", "Psicoterapia R$ 120 · Avaliação R$ 150"],
      ["Plano Vida", "Psicoterapia R$ 110"],
    ].map(([name, sub]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill>Ativo</Pill>
      </Row>
    ))}
  </Window>
);

const ReciboScreen = (
  <Window title="Recibo" actions={<Pill tone="dark">PDF</Pill>}>
    <Who name="Recibo de sessão · R$ 180,00" sub="Aurora P. · 7 dez · Pix" />
    <Buttons items={[["Baixar", true], ["Receita Saúde"]]} />
  </Window>
);

const LembreteScreen = (
  <Window title="WhatsApp" actions={<Pill>confirmou</Pill>}>
    <span className="lp-x-msg" data-in>
      Olá, Aurora! Sua sessão é amanhã às 9h. Confirma?
    </span>
    <Buttons items={[["Confirmo", true], ["Remarcar"], ["Não vou"]]} />
  </Window>
);

const IndicadorScreen = (
  <Window title="Este mês">
    <div className="lp-x-kpis" data-in>
      <Kpi label="Sessões" value="186" tone="ok" />
      <Kpi label="Faltas" value="9" tone="bad" />
      <Kpi label="Recebido" value="R$ 28 mil" />
    </div>
  </Window>
);

export function ResourcesPage() {
  return (
    <PageShell>
      <HeroBlock
        crumb={[["Início", "/"], ["Recursos"]]}
        title={["O dia a dia", "resolvido."]}
        lead="Convênios, recibos, lembretes com confirmação, pagamento por link, equipe com permissões e indicadores. O que soma no fim do mês, em todos os módulos."
        photo={PHOTO("gestao", "Mulher trabalha em pé diante do notebook")}
        screen={IndicadorScreen}
        floats={[LembreteScreen, ReciboScreen]}
        stats={[
          { value: 24, suffix: "h", label: "antes da sessão, o lembrete padrão" },
          { value: 2, label: "formas de pagar pelo link: Pix e cartão" },
          { value: 4, label: "tipos de regra de repasse" },
        ]}
        secondary={["Ver os recursos", "#recursos"]}
      />
      <BeforeAfter
        label="Os problemas que o Elo resolve"
        photo={PHOTO("mesa-trabalho", "Mesa de trabalho com notebook, caderno e celular")}
        title={["Menos planilha,", "mais tempo."]}
        items={[
          { before: "Paciente esquece e falta", after: "Lembrete com confirmação pelo WhatsApp e e-mail." },
          { before: "Cobrança anotada no caderno", after: "Cada sessão vira cobrança, com Pix, cartão e recibo." },
          { before: "Prontuário espalhado em pastas", after: "Evoluções, plano e arquivos numa linha do tempo." },
          { before: "Horário vago sem ninguém saber", after: "A lista de espera avisa quem combina com a vaga." },
          { before: "Recepção vendo o que não devia", after: "Cada cargo vê só a sua parte do consultório." },
        ]}
      />
      <FeatureMosaic
        id="recursos"
        label="Recursos"
        title={["O que soma", "no fim do mês."]}
        intro="Cada recurso aparece onde faz sentido: na agenda, no financeiro, no prontuário ou nas comunicações."
        items={[
          { title: "Controle de convênios", text: "Convênios aceitos, valor por tipo de atendimento e regra de repasse para cada plano.", icon: <HeartHandshake />, tint: "sage", wide: true, screen: ConvenioScreen, href: "/modulos/financeiro" },
          { title: "Recibos e Receita Saúde", text: "Recibo da sessão em PDF e os dados do mês prontos para o carnê-leão.", icon: <Receipt />, tint: "sand", screen: ReciboScreen, href: "/modulos/financeiro" },
          { title: "Confirmação e lembretes", text: "O paciente confirma, remarca ou avisa que não vai pelo link do lembrete.", icon: <Bell />, tint: "clay", screen: LembreteScreen, href: "/modulos/comunicacoes" },
          { title: "Pix e cartão por link", text: "Link de pagamento com baixa automática e aviso de atraso.", icon: <CreditCard />, tint: "lilac", href: "/modulos/financeiro" },
          { title: "Agendamento online", text: "A página da clínica para o paciente marcar, com a sua marca.", icon: <CalendarCheck />, tint: "mint", href: "/para-pacientes" },
          { title: "Teleatendimento", text: "Sala de vídeo no navegador, com convite que só abre perto da hora.", icon: <Video />, tint: "sky", href: "/modulos/agenda" },
          { title: "Equipe e cargos", text: "Recepção, financeiro, terapeutas e leitura, cada um com o seu acesso.", icon: <UserCog />, tint: "sand", href: "/seguranca" },
          { title: "Indicadores", text: "Sessões, comparecimento e receita do mês contra o anterior.", icon: <Banknote />, tint: "ink", wide: true, screen: IndicadorScreen, href: "/modulos/relatorios" },
          { title: "Importar pacientes", text: "Traga a sua lista de pacientes de uma planilha CSV.", icon: <Users />, tint: "mint", href: "/register" },
          { title: "Exportar tudo", text: "Relatórios em PDF e CSV e o prontuário completo quando o paciente pedir.", icon: <Download />, tint: "clay", href: "/modulos/prontuario" },
          { title: "Lia, a assistente", text: "Consulta dados, rascunha textos e propõe ações. Sem diagnóstico.", icon: <MessageCircle />, tint: "lilac", href: "/modulos/lia" },
        ]}
      />
      <PhotoBand
        photo={PHOTO("maos", "Duas pessoas de mãos dadas sobre a mesa")}
        kicker="Para quem cuida"
        text={["Feito para psicólogos, psicanalistas e terapeutas,", "sozinhos ou em clínica."]}
      />
      <FaqBlock
        title={["Perguntas", "frequentes."]}
        items={[
          { q: "Preciso instalar alguma coisa?", a: "Não. O Elo abre no navegador do computador, do tablet e do celular." },
          { q: "Atende sozinho e em clínica?", a: "Sim. Comece sozinho e convide a equipe quando quiser, cada pessoa com o seu cargo." },
          { q: "Consigo trazer meus pacientes?", a: "Sim, de uma planilha CSV. E você exporta os seus dados quando quiser." },
          { q: "Atende convênio?", a: "Você cadastra os convênios, o valor por atendimento e a regra de repasse de cada um." },
        ]}
      />
    </PageShell>
  );
}

// ---------------------------------------------------------------------------- pacientes

function Phone({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="lp-x-mobile">
      <span className="lp-x-mobile-top">
        <b>{title}</b>
        <small>Clínica Horizonte</small>
      </span>
      {children}
    </div>
  );
}

const BookingPhone = (
  <Phone title="Quando fica bom?">
    <span className="lp-x-week-strip">
      {["seg 7", "ter 8", "qua 9", "qui 10", "sex 11"].map((day, index) => (
        <i key={day} className={index === 2 ? "is-on" : undefined}>
          {day}
        </i>
      ))}
    </span>
    <span className="lp-x-slots">
      {["09:00", "10:00", "11:00", "14:00", "15:00", "16:00"].map((slot, index) => (
        <i key={slot} className={index === 4 ? "is-on" : undefined}>
          {slot}
        </i>
      ))}
    </span>
    <span className="lp-x-cta">Continuar</span>
  </Phone>
);

const CadastroPhone = (
  <Phone title="Complete seu cadastro">
    {["Nome completo", "Data de nascimento", "Telefone", "Contato de emergência"].map((field, index) => (
      <span key={field} className="lp-x-field">
        <small>{field}</small>
        <i>{["Aurora Paciente", "12/04/1991", "(21) 9••••-••••", ""][index]}</i>
      </span>
    ))}
    <span className="lp-x-cta">Enviar</span>
  </Phone>
);

const FormPhone = (
  <Phone title="3 de 6">
    <Bar value={0.5} tone="ink" />
    <b className="lp-x-q">Como está o seu sono?</b>
    {["Bem", "Mais ou menos", "Mal"].map((option, index) => (
      <span key={option} className={index === 1 ? "lp-x-opt is-on" : "lp-x-opt"}>
        {option}
      </span>
    ))}
    <span className="lp-x-cta">Continuar</span>
  </Phone>
);

const LembretePhone = (
  <Phone title="Lembrete">
    <span className="lp-x-msg">Olá, Aurora! Sua sessão é amanhã, quarta, às 15h. Confirma?</span>
    <span className="lp-x-cta">Confirmo</span>
    <span className="lp-x-cta is-ghost">Pedir outro horário</span>
  </Phone>
);

const PagarPhone = (
  <Phone title="Pagamento">
    <b className="lp-x-big">R$ 180,00</b>
    <small className="lp-x-sub">Sessão de 9 dez</small>
    <span className="lp-x-qr" aria-hidden="true" />
    <span className="lp-x-cta">Copiar código Pix</span>
  </Phone>
);

const VideoPhone = (
  <Phone title="Teleconsulta">
    <span className="lp-x-cam">
      <span className="lp-x-live">
        <i /> sala de espera
      </span>
      <b>Helena entra em instantes</b>
    </span>
    <span className="lp-x-cta">Entrar na sala</span>
  </Phone>
);

export function PatientsPage() {
  return (
    <PageShell>
      <HeroBlock
        crumb={[["Início", "/"], ["Para pacientes"]]}
        title={["Seu cuidado,", "sem complicação."]}
        lead="Quem é atendido por um consultório no Elo marca, confirma, responde e paga pelo celular, com um link. Sem criar conta e sem decorar senha."
        photo={PHOTO("paciente-celular", "Mulher sentada no sofá usando o celular")}
        screen={
          <Window title="Agendamento online" meta="Clínica Horizonte">
            <Row>
              <Avatar name="Otávio Horizonte" tone={1} />
              <Who name="Otávio Horizonte" sub="Psicólogo · sessão de 50 minutos" />
              <Pill tone="new">quarta, 15h</Pill>
            </Row>
          </Window>
        }
        floats={[LembretePhone, PagarPhone]}
        stats={[
          { value: 0, label: "contas para criar" },
          { value: 1, label: "link para cada coisa" },
          { value: 6, label: "passos que dá para fazer pelo celular" },
        ]}
        secondary={["Como funciona", "#caminho"]}
      />
      <StepStory
        id="caminho"
        label="O caminho do paciente"
        title={["Do primeiro horário", "à sessão."]}
        intro="Cada passo chega por um link pessoal no WhatsApp ou no e-mail."
        steps={[
          { title: "Escolhe o horário", text: "Na página da clínica: profissional, dia e hora livres, presencial ou online. Quem não acha vaga pede um aviso.", screen: BookingPhone, badge: "Novo" },
          { title: "Completa o cadastro", text: "Um link pessoal para preencher os dados, com o consentimento que escolher.", screen: CadastroPhone },
          { title: "Responde a anamnese", text: "Uma pergunta por tela, com progresso e rascunho salvo no aparelho.", screen: FormPhone, badge: "Novo" },
          { title: "Confirma pelo lembrete", text: "Um toque confirma, pede outro horário ou avisa que não vai.", screen: LembretePhone },
          { title: "Paga pelo link", text: "Pix ou cartão, com o recibo depois.", screen: PagarPhone },
          { title: "Entra na teleconsulta", text: "Pelo navegador, sem instalar nada. A sala abre perto do horário.", screen: VideoPhone },
        ]}
      />
      <FeatureMosaic
        label="Para o paciente"
        title={["Feito para", "quem é cuidado."]}
        intro="Quem atende usa o sistema; quem é atendido só precisa do link."
        items={[
          { title: "Sem conta e sem senha", text: "Cada link é pessoal, vale por um tempo e serve para aquela ação.", icon: <KeyRound />, tint: "sage" },
          { title: "Pelo celular", text: "Telas pensadas para o polegar, com letras grandes e um passo por vez.", icon: <Smartphone />, tint: "sand" },
          { title: "Dados protegidos", text: "O que o paciente envia vai só para a clínica que o atende.", icon: <Lock />, tint: "lilac" },
          { title: "Ele escolhe o canal", text: "WhatsApp ou e-mail, e pode pedir para não receber mensagens.", icon: <MessageCircle />, tint: "mint" },
        ]}
      />
      <PhotoBand
        photo={PHOTO("videochamada", "Mulher sorri durante uma videochamada com uma caneca na mão")}
        kicker="Teleconsulta"
        text={["A sessão online abre no navegador,", "sem instalar nada."]}
      />
      <FaqBlock
        title={["Dúvidas de", "quem é atendido."]}
        items={[
          { q: "Preciso baixar um aplicativo?", a: "Não. Tudo abre no navegador do celular ou do computador, pelo link que a clínica envia." },
          { q: "Meus dados ficam com quem?", a: "Com a clínica que atende você. O Elo guarda as informações clínicas com criptografia." },
          { q: "Perdi o link. E agora?", a: "Peça um novo à clínica. Por segurança, os links vencem depois de um tempo." },
        ]}
      />
    </PageShell>
  );
}

// ---------------------------------------------------------------------------- segurança

const AuditScreen = (
  <Window title="Auditoria" meta="hoje">
    {[
      ["Helena H. abriu o prontuário de [P1]", "09:12 · computador do consultório"],
      ["Rita (recepção) remarcou uma sessão", "09:40 · sem acesso clínico"],
      ["Fausto (financeiro) exportou o mês", "10:05 · relatório de recebimentos"],
    ].map(([name, sub]) => (
      <Row key={name}>
        <Who name={name} sub={sub} />
        <Pill tone="muted">registro</Pill>
      </Row>
    ))}
  </Window>
);

const AccessScreen = (
  <Window title="Permissões" meta="Recepção">
    {[
      ["Agenda", "ver e organizar", "ok"],
      ["Pacientes", "cadastro", "ok"],
      ["Prontuário", "sem acesso", "bad"],
      ["Financeiro", "sem acesso", "bad"],
    ].map(([area, level, tone]) => (
      <Row key={area}>
        <Who name={area} sub={level} />
        <Pill tone={tone as "ok" | "bad"}>{tone === "ok" ? "liberado" : "bloqueado"}</Pill>
      </Row>
    ))}
  </Window>
);

const CipherScreen = (
  <Window title="Evolução" actions={<Pill tone="dark">cifrada</Pill>}>
    <span className="lp-x-code">gAAAAABn4…x9Qk2v8Lr0P…</span>
    <small className="lp-x-sub">É assim que o texto fica guardado no banco</small>
  </Window>
);

export function SecurityPage() {
  return (
    <PageShell>
      <HeroBlock
        crumb={[["Início", "/"], ["Segurança"]]}
        title={["Sigilo não é", "um opcional."]}
        lead="O prontuário fica cifrado, cada pessoa da equipe vê só a sua parte e todo acesso fica registrado. Feito para a LGPD e para o sigilo de quem cuida."
        photo={PHOTO("maos", "Duas pessoas de mãos dadas sobre a mesa")}
        screen={AccessScreen}
        floats={[CipherScreen, AuditScreen]}
        stats={[
          { value: 6, label: "cargos com acesso próprio" },
          { value: 2, label: "camadas: servidor e tela" },
          { value: 1, label: "login para cada pessoa da equipe" },
        ]}
        secondary={["Como protegemos", "#protecao"]}
      />
      <FeatureMosaic
        id="protecao"
        label="Proteção"
        title={["Cuidado em", "cada camada."]}
        intro="Segurança não é um botão escondido: o servidor confere cada pedido de cada pessoa."
        items={[
          { title: "Prontuário cifrado", text: "Evoluções, anamnese e documentos clínicos ficam cifrados no banco.", icon: <Lock />, tint: "ink", wide: true, screen: CipherScreen },
          { title: "Acesso por cargo", text: "Recepção não abre prontuário; financeiro não vê evolução. A clínica ajusta o resto.", icon: <UserCog />, tint: "sage", screen: AccessScreen },
          { title: "Auditoria de acessos", text: "Quem abriu, alterou ou exportou, e quando.", icon: <Eye />, tint: "sand", screen: AuditScreen, wide: true },
          { title: "Vídeo de ponta a ponta", text: "A teleconsulta é cifrada no navegador de quem participa.", icon: <Video />, tint: "lilac" },
          { title: "Links que vencem", text: "Os links do paciente são pessoais, têm prazo e servem para uma ação.", icon: <KeyRound />, tint: "mint" },
          { title: "Arquivos verificados", text: "Todo arquivo enviado é verificado antes de entrar no prontuário.", icon: <FileCheck2 />, tint: "clay" },
          { title: "Login protegido", text: "Sessões com expiração e verificação em duas etapas para quem quiser.", icon: <Fingerprint />, tint: "sky" },
          { title: "Seus dados, sua saída", text: "Exporte tudo quando quiser; nada fica preso.", icon: <Database />, tint: "sand" },
        ]}
      />
      <BeforeAfter
        label="LGPD na prática"
        photo={PHOTO("sessao-anotacoes", "Terapeuta faz anotações durante uma conversa")}
        title={["O que muda", "no seu dia."]}
        items={[
          { before: "Prontuário em pasta sem tranca", after: "Texto clínico cifrado e acesso só para quem atende." },
          { before: "Senha compartilhada pela equipe", after: "Cada pessoa com o seu login e o seu cargo." },
          { before: "Sem saber quem viu o quê", after: "Auditoria com quem acessou, alterou e exportou." },
          { before: "Consentimento em papel solto", after: "O paciente escolhe o consentimento no cadastro." },
        ]}
      />
      <FeatureMosaic
        label="Princípios"
        title={["Ética de quem cuida,", "no código."]}
        intro="As regras que valem para toda a equipe e também para a Lia, a assistente."
        items={[
          { title: "Mínimo necessário", text: "Cada tela pede e mostra só o que a tarefa precisa.", icon: <ShieldCheck />, tint: "sage" },
          { title: "IA sem diagnóstico", text: "A Lia não diagnostica, não prescreve e não vê nome nem contato do paciente.", icon: <Stethoscope />, tint: "sand" },
          { title: "Consentimento do paciente", text: "No cadastro, o paciente escolhe e registra o próprio consentimento.", icon: <ScrollText />, tint: "lilac" },
          { title: "Termos claros", text: "Termos de uso e política de privacidade em português simples.", icon: <FileText />, tint: "mint", href: "/politica-de-privacidade" },
        ]}
      />
      <FaqBlock
        title={["Perguntas sobre", "segurança."]}
        items={[
          { q: "Quem consegue abrir um prontuário?", a: "Quem atende o paciente e a gestão da clínica. Recepção e financeiro não abrem." },
          { q: "Como o conteúdo clínico é guardado?", a: "Cifrado no banco de dados. Só aparece para quem tem acesso pelo cargo." },
          { q: "Posso levar meus dados embora?", a: "Sim. Exporte relatórios e prontuários quando quiser." },
          { q: "A teleconsulta é gravada?", a: "Não. A sala é cifrada de ponta a ponta e nada é gravado pelo Elo." },
        ]}
      />
    </PageShell>
  );
}

