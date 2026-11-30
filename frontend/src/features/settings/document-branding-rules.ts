/** Regras puras da identidade dos documentos; espelham ``services/branded_layout.py``. */

export interface BrandingConfig {
  logo_position: "left" | "center" | "right" | "none";
  logo_source: "clinic" | "own";
  logo_height: number;
  title: string;
  show_address: boolean;
  show_phone: boolean;
  header_lines: string[];
  header_color: string;
  header_band: boolean;
  header_band_color: string;
  header_divider: boolean;
  header_divider_color: string;
  title_color: string;
  font: "sans" | "serif";
  footer_lines: string[];
  footer_align: "left" | "center" | "right";
  footer_color: string;
  footer_divider: boolean;
  footer_divider_color: string;
  page_numbers: boolean;
}

export type Variables = Record<string, string>;

/** Troca as variáveis; as vazias somem com o separador que sobraria. */
export function fillText(text: string, variables: Variables): string {
  return text
    .replace(/\{([a-z_]+)\}/g, (match, name: string) => variables[name] ?? match)
    .replace(/\s*([·|])(\s*[·|])+\s*/g, " $1 ")
    .replace(/^[\s·|]+|[\s·|]+$/g, "")
    .replace(/\s+/g, " ");
}

/** Variáveis que o gerador não conhece naquele lugar. */
export function unknownVariables(text: string, allowed: readonly string[]): string[] {
  return [...text.matchAll(/\{([a-z_]+)\}/g)].map((match) => match[1]).filter((name) => !allowed.includes(name));
}

export function headerTexts(config: BrandingConfig, variables: Variables) {
  const lines = [
    config.show_address ? variables.endereco : "",
    config.show_phone ? variables.telefone : "",
    ...config.header_lines.map((line) => fillText(line, variables)),
  ];
  return { title: fillText(config.title, variables) || variables.clinica, lines: lines.filter(Boolean) };
}

export function footerTexts(config: BrandingConfig, variables: Variables): string[] {
  const page = { ...variables, pagina: "1", total_paginas: "1" };
  return [...config.footer_lines, config.page_numbers ? "Página {pagina} de {total_paginas}" : ""]
    .map((line) => fillText(line, page))
    .filter(Boolean);
}

export const isColor = (value: string) => /^#[0-9A-Fa-f]{6}$/.test(value);

/** Contraste WCAG entre duas cores #RRGGBB, de 1 a 21. */
export function contrast(a: string, b: string): number {
  const luminance = (color: string) => {
    const [red, green, blue] = [1, 3, 5].map((start) => {
      const value = parseInt(color.slice(start, start + 2), 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Textos que ficariam difíceis de ler no papel. */
export function lowContrast(config: BrandingConfig): string[] {
  const header = config.header_band ? config.header_band_color : "#FFFFFF";
  const pairs: Array<[string, string, string]> = [
    ["cabeçalho", config.header_color, header],
    ["título do documento", config.title_color, "#FFFFFF"],
    ["rodapé", config.footer_color, "#FFFFFF"],
  ];
  return pairs.filter(([, text, paper]) => isColor(text) && isColor(paper) && contrast(text, paper) < 3).map(([name]) => name);
}
