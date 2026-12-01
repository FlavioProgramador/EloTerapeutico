import Image from "next/image";

/*
 * Telas demonstrativas do produto, em HTML para ficarem nítidas em qualquer
 * tela. Todos os nomes, datas e valores são fictícios.
 */

export const HERO_PHOTO = "/landing/hero-couple.webp";

type Tone = "ok" | "wait" | "dark";

function Tag({ tone = "ok", children }: { tone?: Tone; children: React.ReactNode }) {
  const toneClass = tone === "wait" ? " lp-tag-wait" : tone === "dark" ? " lp-tag-dark" : "";
  return <span className={`lp-tag${toneClass}`}>{children}</span>;
}

function Row({
  time,
  who,
  tag,
  tone,
  aside,
}: {
  time?: string;
  who: string;
  tag?: string;
  tone?: Tone;
  aside?: string;
}) {
  return (
    <div className="lp-ui-row">
      {time && <time>{time}</time>}
      <span className="lp-ui-who">{who}</span>
      {aside && <span className="lp-ui-aside">{aside}</span>}
      {tag && <Tag tone={tone}>{tag}</Tag>}
    </div>
  );
}

export function AgendaToday({ compact = false }: { compact?: boolean }) {
  return (
    <div className="lp-ui">
      <div className="lp-ui-h">
        <b>{compact ? "Hoje" : "Agenda · quinta, 20 nov"}</b>
        <span>{compact ? "qui, 20 nov" : "4 sessões"}</span>
      </div>
      <Row time="08:00" who="Ana C." tag="Confirmada" />
      <Row time="09:30" who="Marcos L." tag="Vídeo" tone="dark" />
      <Row time="11:00" who="Juliana R." tag="Aguardando" tone="wait" />
      {!compact && <Row time="14:00" who="Paulo e Rita" tag="Casal" />}
    </div>
  );
}

export function PaymentCard() {
  return (
    <div className="lp-ui">
      <div className="lp-ui-h">
        <b>Cobrança</b>
        <Tag>Pago</Tag>
      </div>
      <div className="lp-ui-big" style={{ fontSize: 22 }}>R$ 160,00</div>
      <span className="lp-ui-note">Sessão de 20/11 · PIX</span>
    </div>
  );
}

export function EvolutionScreen() {
  return (
    <div className="lp-ui">
      <div className="lp-ui-h">
        <b>Ana C. · evolução 12</b>
        <Tag tone="dark">acesso clínico</Tag>
      </div>
      <p className="lp-ui-text">Relata semana mais estável e retomada das caminhadas.</p>
      <div className="lp-ui-lines" aria-hidden="true">
        <span style={{ width: "92%" }} />
        <span style={{ width: "76%" }} />
      </div>
      <div style={{ marginTop: 12 }}>
        <Row who="Meta: rotina de sono" tag="em progresso" />
        <Row who="Meta: crises no trabalho" tag="iniciada" tone="wait" />
      </div>
    </div>
  );
}

export function ReceivablesScreen() {
  return (
    <div className="lp-ui">
      <div className="lp-ui-h">
        <b>Novembro</b>
        <span>a receber</span>
      </div>
      <div className="lp-ui-big">R$ 2.480,00</div>
      <Row who="Ana C. · sessão 20/11" tag="Pago · PIX" />
      <Row who="Marcos L. · sessão 18/11" tag="Pendente" tone="wait" />
      <Row who="Juliana R. · mensalidade" tag="Vence 25/11" tone="wait" />
    </div>
  );
}

export function DocumentScreen() {
  return (
    <div className="lp-ui">
      <div className="lp-ui-h">
        <b>Declaração de comparecimento</b>
        <span>nº 0042</span>
      </div>
      <div className="lp-ui-lines" aria-hidden="true">
        <span style={{ width: "58%" }} />
        <span style={{ width: "96%" }} />
        <span style={{ width: "90%" }} />
        <span style={{ width: "84%" }} />
      </div>
      <div style={{ marginTop: 16 }}>
        <Row who="Assinada pelo profissional responsável" tag="PDF" />
      </div>
    </div>
  );
}

export function FormScreen() {
  return (
    <div className="lp-ui">
      <div className="lp-ui-h">
        <b>Questionário inicial</b>
        <Tag>respondido</Tag>
      </div>
      <Row who="Como tem sido o seu sono?" aside="Irregular" />
      <Row who="O que te trouxe até aqui?" aside="Ansiedade" />
      <Row who="Já fez terapia antes?" aside="Sim" />
    </div>
  );
}

export function VideoScreen({ label = "Ao vivo · 32 min" }: { label?: string }) {
  return (
    <div className="lp-ui lp-ui-video">
      <Image src={HERO_PHOTO} alt="" fill sizes="(min-width: 1024px) 540px, 90vw" />
      <span className="lp-live">
        <i />
        {label}
      </span>
    </div>
  );
}

export function ReportScreen() {
  const bars = [48, 62, 56, 74, 84, 98];
  return (
    <div className="lp-ui">
      <div className="lp-ui-h">
        <b>Sessões por mês</b>
        <span>últimos 6 meses</span>
      </div>
      <svg className="lp-bars" viewBox="0 0 300 110" role="presentation">
        {bars.map((height, index) => (
          <rect
            key={index}
            x={6 + index * 50}
            y={110 - height}
            width="34"
            height={height}
            rx="2"
            fill={index === bars.length - 1 ? "#e2712b" : "#0d0d0c"}
            opacity={index === bars.length - 1 ? 1 : 0.22}
          />
        ))}
      </svg>
      <Row who="Faltas no mês" tag="2 de 46" />
    </div>
  );
}
