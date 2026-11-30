"use client";

import type { CSSProperties } from "react";

import { footerTexts, headerTexts, type BrandingConfig, type Variables } from "../document-branding-rules";

const FONTS = {
  sans: "'DejaVu Sans', Helvetica, Arial, sans-serif",
  serif: "'DejaVu Serif', Georgia, 'Times New Roman', serif",
} as const;

/** 1 mm da folha A4 em unidades do contêiner: a folha encolhe sem mudar a proporção. */
const mm = (value: number) => `${(value / 210) * 100}cqw`;
const pt = (value: number) => mm(value * 0.3528);

/** Folha desenhada na hora, com as mesmas medidas do PDF. Sempre papel branco, nos dois temas. */
export function DocumentPaper({ config, variables, logo }: { config: BrandingConfig; variables: Variables; logo: string | null }) {
  const header = headerTexts(config, variables);
  const footer = footerTexts(config, variables);
  const position = config.logo_position;
  const showLogo = position !== "none";
  const beside = showLogo && position !== "center";

  const logoBox = !showLogo ? null : logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} alt="" style={{ height: mm(config.logo_height), maxWidth: mm(70), objectFit: "contain" }} />
  ) : (
    <span
      style={{
        height: mm(config.logo_height),
        width: mm(config.logo_height * 1.4),
        fontSize: pt(7),
        border: "1px dashed #B8B8C8",
        color: "#70707F",
        display: "grid",
        placeItems: "center",
      }}
    >
      Sem logo
    </span>
  );

  const headerStyle: CSSProperties = {
    color: config.header_color,
    lineHeight: 1.3,
    display: "flex",
    alignItems: "center",
    flexDirection: position === "center" ? "column" : position === "right" ? "row-reverse" : "row",
    textAlign: position === "center" ? "center" : "left",
    gap: position === "center" ? mm(1) : mm(5),
    paddingBottom: mm(2),
    borderBottom: config.header_divider ? `${mm(0.4)} solid ${config.header_divider_color}` : undefined,
    ...(config.header_band ? { background: config.header_band_color, padding: mm(4), borderRadius: mm(2) } : {}),
  };

  return (
    <div style={{ containerType: "inline-size" }} className="w-full">
      <div
        role="img"
        aria-label="Prévia da folha com a identidade escolhida"
        className="flex aspect-[210/297] flex-col overflow-hidden rounded-md bg-white shadow-[0_24px_60px_-24px_rgba(0,0,0,0.45)] ring-1 ring-black/5"
        style={{ fontFamily: FONTS[config.font], color: "#172033", padding: `${mm(12)} ${mm(20)}`, fontSize: pt(11), lineHeight: 1.55 }}
      >
        <div style={headerStyle}>
          {logoBox}
          <div style={beside ? { flex: 1, minWidth: 0 } : undefined}>
            <div style={{ fontSize: pt(14), fontWeight: 700, overflowWrap: "anywhere" }}>{header.title}</div>
            {header.lines.map((line, index) => (
              <div key={index} style={{ fontSize: pt(9), overflowWrap: "anywhere" }}>
                {line}
              </div>
            ))}
          </div>
        </div>
        <div style={{ flex: 1, paddingTop: mm(5), overflow: "hidden" }}>
          <div style={{ fontSize: pt(18), fontWeight: 700, color: config.title_color, marginBottom: mm(4), lineHeight: 1.3 }}>
            Declaração de comparecimento
          </div>
          <div style={{ marginBottom: mm(3) }}>
            Declaro, para os devidos fins, que a pessoa atendida compareceu a esta clínica na data de hoje.
          </div>
          <div>O texto real vem do modelo escolhido ao gerar o documento.</div>
          <div style={{ marginTop: mm(14), textAlign: "center" }}>
            <div style={{ borderTop: "1px solid #334155", width: mm(74), margin: `0 auto ${mm(2)}` }} />
            <strong>Nome do profissional</strong>
          </div>
        </div>
        <div
          style={{
            color: config.footer_color,
            fontSize: pt(8),
            lineHeight: 1.4,
            textAlign: config.footer_align,
            paddingTop: mm(2),
            borderTop: config.footer_divider ? `${mm(0.4)} solid ${config.footer_divider_color}` : undefined,
            overflowWrap: "anywhere",
          }}
        >
          {footer.map((line, index) => (
            <div key={index}>{line}</div>
          ))}
          <div>Documento de exemplo</div>
        </div>
      </div>
    </div>
  );
}
