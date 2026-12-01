/** Regras de tela do Suporte, sem dependência de React. */

export interface Article {
  slug: string;
  category: string;
  title: string;
  keywords: string[];
  text: string;
  steps: string[];
  href: string;
  frequent: boolean;
}

export interface NewsItem {
  slug: string;
  published_on: string;
  kind: "new" | "improved" | "fixed";
  title: string;
  text: string;
  article: string;
}

export type SupportTab = "ajuda" | "novidades" | "ideias";

export function resolveTab(value: string | null): SupportTab {
  return value === "novidades" || value === "ideias" ? value : "ajuda";
}

export function fold(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

const STOP_WORDS = new Set(["a", "o", "as", "os", "um", "uma", "de", "da", "do", "das", "dos", "e", "em", "no", "na", "para", "por", "com", "como", "faco", "eu", "que"]);

/**
 * Busca no próprio navegador: o que a pessoa digita não sai da tela.
 * Todas as palavras precisam aparecer; título vale mais que palavra-chave, que vale mais que texto.
 */
export function searchArticles(articles: Article[], query: string): Article[] {
  const words = fold(query)
    .split(/[^a-z0-9-]+/)
    .filter((word) => word && !STOP_WORDS.has(word));
  if (!words.length) return [];
  const scored: Array<[number, Article]> = [];
  for (const article of articles) {
    const title = fold(article.title);
    const keywords = article.keywords.join(" ");
    const body = fold([article.text, ...article.steps].join(" "));
    let score = 0;
    for (const word of words) {
      const value = title.includes(word) ? 5 : keywords.includes(word) ? 3 : body.includes(word) ? 1 : 0;
      if (!value) {
        score = 0;
        break;
      }
      score += value;
    }
    if (score) scored.push([score, article]);
  }
  return scored.sort((a, b) => b[0] - a[0]).map(([, article]) => article);
}

/** Novidades agrupadas por dia, na ordem recebida. */
export function groupByDay(news: NewsItem[]): Array<{ day: string; items: NewsItem[] }> {
  const groups: Array<{ day: string; items: NewsItem[] }> = [];
  for (const item of news) {
    const last = groups.at(-1);
    if (last?.day === item.published_on) last.items.push(item);
    else groups.push({ day: item.published_on, items: [item] });
  }
  return groups;
}

/** Mesmos formatos que o servidor recusa: avisa antes do envio. */
const PERSONAL = [
  /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/,
  /(?<!\d)(?:\+?55\s?)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}(?!\d)/,
  /[^\s@]+@[^\s@]+\.[^\s@]{2,}/,
];

export function hasPersonalData(text: string): boolean {
  return PERSONAL.some((pattern) => pattern.test(text));
}

/** Link do WhatsApp do suporte; número inválido não vira link. */
export function whatsAppLink(number: string): string | null {
  const digits = number.replace(/\D/g, "");
  return digits.length >= 12 && digits.length <= 13 ? `https://wa.me/${digits}` : null;
}
