/**
 * Grades da Visão geral. Cada cargo recebe uma quantidade de cartões, e a linha
 * sempre se fecha: o número de colunas acompanha o de cartões, sem buraco no fim.
 */

/** Indicadores do topo. No celular são duas colunas, e o último ímpar ocupa a linha. */
export function metricsGrid(count: number): string {
  if (count <= 1) return "grid-cols-1";
  const columns = { 2: "", 3: "lg:grid-cols-3", 4: "xl:grid-cols-4" }[count] ?? "xl:grid-cols-4";
  return `grid-cols-2 ${columns}`.trim();
}

export function metricSpan(index: number, count: number): string {
  if (count <= 1 || count % 2 === 0 || index !== count - 1) return "";
  return count === 3 ? "max-lg:col-span-2" : "max-xl:col-span-2";
}

/** Cartões de baixo: um por linha no celular; no tablet, o último ímpar ocupa a linha. */
export function cardsGrid(count: number): string {
  if (count <= 1) return "grid-cols-1";
  return count === 2 ? "md:grid-cols-2" : "md:grid-cols-2 xl:grid-cols-3";
}

export function lastCardSpan(count: number): string {
  return count === 3 ? "md:max-xl:col-span-full" : "";
}
