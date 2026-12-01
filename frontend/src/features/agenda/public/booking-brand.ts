/** Cores da clínica na página pública, sempre com texto legível. */

const COLOR = /^#[0-9A-Fa-f]{6}$/;

function luminance(color: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Preto ou branco, o que se lê melhor sobre a cor. */
export function readableOn(color: string): "#000000" | "#FFFFFF" {
  return contrastRatio(color, "#FFFFFF") >= contrastRatio(color, "#000000") ? "#FFFFFF" : "#000000";
}

/**
 * Estilo da página: uma cor principal (botões e escolhas) e uma secundária (faixa do topo).
 * Cor inválida ou ausente não muda nada. O valor passa por formato fixo antes de virar CSS.
 */
export function brandStyle(primary?: string, secondary?: string): Record<string, string> {
  const main = primary && COLOR.test(primary) ? primary : null;
  const band = secondary && COLOR.test(secondary) ? secondary : main;
  return {
    ...(main ? { "--clinic": main, "--on-clinic": readableOn(main) } : {}),
    ...(band ? { "--clinic-band": band } : {}),
  };
}
