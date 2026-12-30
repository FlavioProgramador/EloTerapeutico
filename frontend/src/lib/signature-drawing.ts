/** Regras do quadro de assinatura, sem React. O servidor confere tudo de novo e desenha a imagem. */

export type SignaturePoint = [number, number];

export interface SignatureDrawing {
  strokes: SignaturePoint[][];
  width: number;
  height: number;
}

/** Limites um pouco abaixo dos do servidor (200 traços, 4000 pontos). */
export const MAX_STROKES = 190;
export const MAX_POINTS = 3900;
const MIN_STEP = 1.5;
const MIN_LENGTH = 0.15;

const round = (value: number) => Math.round(value * 10) / 10;
const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);

/** Posição do dedo no quadro, na escala em que o desenho começou (a tela pode girar no meio). */
export function pointIn(
  client: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number },
  size: { width: number; height: number },
): SignaturePoint {
  return [
    round(clamp(((client.x - box.left) / box.width) * size.width, size.width)),
    round(clamp(((client.y - box.top) / box.height) * size.height, size.height)),
  ];
}

function countPoints(drawing: SignatureDrawing): number {
  return drawing.strokes.reduce((total, stroke) => total + stroke.length, 0);
}

export function startStroke(drawing: SignatureDrawing, point: SignaturePoint): SignatureDrawing {
  if (drawing.strokes.length >= MAX_STROKES || countPoints(drawing) >= MAX_POINTS) return drawing;
  return { ...drawing, strokes: [...drawing.strokes, [point]] };
}

/** Continua o último traço; ignora tremidas menores que 1,5 px. */
export function extendStroke(drawing: SignatureDrawing, point: SignaturePoint): SignatureDrawing {
  const last = drawing.strokes.at(-1);
  const from = last?.at(-1);
  if (!last || !from || countPoints(drawing) >= MAX_POINTS) return drawing;
  if (Math.hypot(point[0] - from[0], point[1] - from[1]) < MIN_STEP) return drawing;
  return { ...drawing, strokes: [...drawing.strokes.slice(0, -1), [...last, point]] };
}

/** Um toque sem querer não é assinatura. */
export function isSigned(drawing: SignatureDrawing | null): drawing is SignatureDrawing {
  if (!drawing) return false;
  let length = 0;
  for (const stroke of drawing.strokes) {
    for (let index = 1; index < stroke.length; index += 1) {
      length += Math.hypot(stroke[index][0] - stroke[index - 1][0], stroke[index][1] - stroke[index - 1][1]);
    }
  }
  return length >= drawing.width * MIN_LENGTH;
}

/** Caminho SVG com curvas pelos pontos médios, como o servidor desenha. */
export function strokePath(points: SignaturePoint[]): string {
  if (!points.length) return "";
  const [first, ...rest] = points;
  if (!rest.length) return `M${first[0]} ${first[1]}h0.1`;
  if (rest.length === 1) return `M${first[0]} ${first[1]}L${rest[0][0]} ${rest[0][1]}`;
  let path = `M${first[0]} ${first[1]}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const [x, y] = points[index];
    const next = points[index + 1];
    const end = index === points.length - 2 ? next : [round((x + next[0]) / 2), round((y + next[1]) / 2)];
    path += `Q${x} ${y} ${end[0]} ${end[1]}`;
  }
  return path;
}
