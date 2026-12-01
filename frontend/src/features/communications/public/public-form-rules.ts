export interface PublicField {
  id: number;
  type: string;
  label: string;
  placeholder?: string;
  help_text?: string;
  required: boolean;
  config?: {
    options?: string[];
    min?: number;
    max?: number;
    step?: number;
    min_label?: string;
    max_label?: string;
    max_length?: number;
    unit?: string;
    allow_other?: boolean;
    allow_future?: boolean;
    allow_past?: boolean;
  };
}

/** Mesma regra do backend; zero e falso são respostas. */
export function emptyAnswer(value: unknown): boolean {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

const MAX_POINTS = 21;

/** Pontos da escala como botões; escalas longas devolvem vazio e viram campo numérico. */
export function scalePoints(config: PublicField["config"]): number[] {
  const min = config?.min ?? 1;
  const max = config?.max ?? 10;
  const step = config?.step && config.step > 0 ? config.step : 1;
  const count = Math.floor((max - min) / step + 1e-9) + 1;
  if (count < 1 || count > MAX_POINTS) return [];
  return Array.from({ length: count }, (_, index) => Number((min + index * step).toFixed(6)));
}
