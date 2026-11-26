/**
 * Dinheiro em reais, num lugar só.
 *
 * Na tela o valor é sempre "1.234,56" (pt-BR). Para a API ele vira "1234.56".
 * Antes cada formulário convertia do seu jeito e "1.200,00" chegava a virar
 * R$ 1,20 (só a vírgula era trocada por ponto).
 */

const BRL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const PLAIN = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Maior valor aceito nos campos de dinheiro (R$ 9.999.999,99). */
export const MAX_MONEY = 9_999_999.99;

/** "R$ 1.234,56" a partir de número ou texto da API ("1234.56"). */
export function formatBRL(value: number | string | null | undefined): string {
  const number = typeof value === "number" ? value : parseMoney(value ?? "");
  return BRL.format(number ?? 0);
}

/**
 * Lê o que a pessoa digitou ou o que veio da API: "1.234,56", "1234,56",
 * "1234.56", "R$ 150", "150". Devolve null se não for um valor.
 */
export function parseMoney(input: string | number | null | undefined): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? round2(input) : null;
  const text = String(input ?? "")
    .replace(/[R$\s ]/g, "")
    .trim();
  if (!text || !/^-?[\d.,]+$/.test(text)) return null;

  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  let normalized: string;
  if (lastComma > -1 && lastComma > lastDot) {
    // Vírgula decimal (pt-BR): pontos são milhar.
    normalized = text.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > -1 && lastComma > -1) {
    // "1,234.56": vírgulas são milhar.
    normalized = text.replace(/,/g, "");
  } else if (lastDot > -1) {
    // Só pontos: "1234.56" é decimal; "1.234" ou "1.234.567" é milhar.
    const decimals = text.length - lastDot - 1;
    const dots = (text.match(/\./g) || []).length;
    normalized = dots === 1 && decimals !== 3 ? text : text.replace(/\./g, "");
  } else {
    normalized = text;
  }
  const number = Number(normalized);
  return Number.isFinite(number) ? round2(number) : null;
}

/** Valor para a API: "1234.56". Vazio ou inválido vira "". */
export function toApiMoney(input: string | number | null | undefined): string {
  const number = parseMoney(input);
  return number === null ? "" : number.toFixed(2);
}

/** Valor da API ("1234.56") para o campo da tela ("1.234,56"). */
export function toInputMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const number = parseMoney(value);
  return number === null ? "" : PLAIN.format(number);
}

/**
 * Máscara enquanto digita, como em app de banco: os dígitos entram pela
 * direita ("1" → "0,01", "150" → "1,50", "15000" → "150,00").
 */
export function maskMoneyTyping(raw: string): string {
  const digits = raw.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 11);
  if (!digits) return "";
  const cents = Math.min(Number(digits), Math.round(MAX_MONEY * 100));
  return PLAIN.format(cents / 100);
}

/** Mensagem de erro para um campo de dinheiro, ou null se estiver ok. */
export function moneyError(
  input: string,
  { required = true, min = 0.01, max = MAX_MONEY, label = "o valor" } = {},
): string | null {
  if (!input.trim()) return required ? `Informe ${label}.` : null;
  const number = parseMoney(input);
  if (number === null) return `Informe ${label} em reais, por exemplo 150,00.`;
  if (number < min) return min > 0 ? `${capitalize(label)} precisa ser maior que zero.` : `${capitalize(label)} não pode ser negativo.`;
  if (number > max) return `${capitalize(label)} passa do limite de ${BRL.format(max)}.`;
  return null;
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
