/**
 * Larguras (1 a `columns` colunas) para cada linha fechar sem buraco: quando um
 * cartão não cabe na linha, o anterior estica até o fim dela; o último também.
 */
export function fillRows(wants: number[], columns = 3): number[] {
  const spans = wants.map((want) => Math.min(Math.max(1, want), columns));
  let used = 0;
  spans.forEach((span, index) => {
    if (used + span > columns) {
      spans[index - 1] += columns - used;
      used = 0;
    }
    used = (used + span) % columns;
  });
  if (used && spans.length) spans[spans.length - 1] += columns - used;
  return spans;
}
