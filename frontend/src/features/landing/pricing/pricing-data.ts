import type { Plan, PlanPrice } from "@/features/billing/types";

/**
 * Comparação dos planos na página /precos. Tudo vem de `billing/plans/`, o mesmo
 * cadastro que libera as telas; aqui só se decide como mostrar.
 * Puro (só imports de tipo) para rodar em `node --test`.
 */

/** Sim, não, ou um texto curto (limite). `rank` ordena para saber o que cada plano acrescenta. */
export type Cell = { kind: "yes"; rank: number } | { kind: "no"; rank: 0 } | { kind: "text"; text: string; rank: number };

export interface Row {
  key: string;
  name: string;
  hint?: string;
  /** Página do módulo na landing. */
  href?: string;
  cell: (plan: Plan) => Cell | null;
  /** Como a linha aparece em "o que libera" (ex.: "Pacientes ilimitados"). */
  unlock: (cell: Cell) => string;
}

export interface Group {
  name: string;
  rows: Row[];
}

const YES: Cell = { kind: "yes", rank: 1 };
const NO: Cell = { kind: "no", rank: 0 };
const UNLIMITED_RANK = Number.MAX_SAFE_INTEGER;

const count = (value: number) => new Intl.NumberFormat("pt-BR").format(value);

function flag(value: boolean | undefined): Cell {
  return value ? YES : NO;
}

/** `null` = sem limite; 0 = não incluso; n = até n. */
function limit(value: number | null | undefined, unlimited: string, format = (n: number) => `até ${count(n)}`): Cell | null {
  if (value === undefined) return null;
  if (value === null) return { kind: "text", text: unlimited, rank: UNLIMITED_RANK };
  if (value <= 0) return NO;
  return { kind: "text", text: format(value), rank: value };
}

export function storageLabel(megabytes: number): string {
  if (megabytes >= 1024) {
    const gigabytes = megabytes / 1024;
    return `${Number.isInteger(gigabytes) ? gigabytes : gigabytes.toFixed(1).replace(".", ",")} GB`;
  }
  return `${count(megabytes)} MB`;
}

function feature(key: keyof Plan["features"], name: string, hint: string, slug?: string): Row {
  return {
    key,
    name,
    hint,
    href: slug ? `/modulos/${slug}` : undefined,
    cell: (plan) => (key in plan.features ? flag(plan.features[key]) : null),
    unlock: () => name,
  };
}

const text = (cell: Cell) => (cell.kind === "text" ? cell.text : "");

export const GROUPS: Group[] = [
  {
    name: "Consultório",
    rows: [
      feature("agenda", "Agenda", "Sessões, recorrência e horários livres", "agenda"),
      {
        key: "patients",
        name: "Pacientes",
        hint: "Ficha, contatos e histórico",
        cell: (plan) => limit(plan.max_patients, "ilimitados"),
        unlock: (cell) => (cell.rank === UNLIMITED_RANK ? "Pacientes ilimitados" : `Pacientes: ${text(cell)}`),
      },
      feature("clinical_records", "Prontuário", "Evoluções com sigilo por profissional", "prontuario"),
      feature("telemedicine", "Teleatendimento", "Sala de vídeo ligada à sessão"),
    ],
  },
  {
    name: "Gestão",
    rows: [
      feature("financial", "Financeiro", "Cobranças, recebimentos e atrasos", "financeiro"),
      feature("documents", "Documentos", "Modelos, atestados e declarações", "documentos"),
      feature("forms", "Formulários", "Anamnese e escalas enviadas por link", "formularios"),
      feature("reports", "Relatórios", "Atendimentos, faltas e receita", "relatorios"),
    ],
  },
  {
    name: "Comunicação",
    rows: [
      {
        key: "emails",
        name: "E-mails para pacientes",
        hint: "Lembretes e avisos, por mês",
        href: "/modulos/comunicacoes",
        cell: (plan) => (plan.communications ? limit(plan.communications.emails_per_month, "sem limite", count) : null),
        unlock: (cell) => (cell.rank === UNLIMITED_RANK ? "E-mails sem limite" : `${text(cell)} e-mails por mês`),
      },
      {
        key: "templates",
        name: "Modelos de mensagem próprios",
        cell: (plan) => (plan.communications ? limit(plan.communications.custom_templates, "sem limite") : null),
        unlock: (cell) => `Modelos de mensagem próprios (${text(cell)})`,
      },
      {
        key: "automations",
        name: "Automações",
        hint: "Mensagens que saem sozinhas, como o lembrete da sessão",
        cell: (plan) => (plan.communications ? limit(plan.communications.automations, "sem limite") : null),
        unlock: (cell) => `Automações (${text(cell)})`,
      },
      {
        key: "whatsapp",
        name: "WhatsApp",
        cell: (plan) => (plan.communications ? flag(plan.communications.whatsapp) : null),
        unlock: () => "WhatsApp",
      },
    ],
  },
  {
    name: "Lia e espaço",
    rows: [
      feature("ai", "Lia", "Rascunhos e resumos que você revisa", "lia"),
      {
        key: "storage",
        name: "Armazenamento",
        hint: "Anexos e documentos",
        cell: (plan) => limit(plan.max_storage_mb, "sem limite", storageLabel),
        unlock: (cell) => (cell.rank === UNLIMITED_RANK ? "Armazenamento sem limite" : `${text(cell)} de armazenamento`),
      },
    ],
  },
];

/** Linha some quando nenhum plano tem o dado, ou quando nenhum plano a inclui (ex.: WhatsApp ainda desligado). */
function rowVisible(row: Row, plans: Plan[]): boolean {
  const cells = plans.map(row.cell);
  return cells.some((cell) => cell !== null) && cells.some((cell) => cell !== null && cell.kind !== "no");
}

export function visibleGroups(plans: Plan[]): Group[] {
  return GROUPS.map((group) => ({ ...group, rows: group.rows.filter((row) => rowVisible(row, plans)) })).filter(
    (group) => group.rows.length > 0,
  );
}

export interface Unlocks {
  /** Nome do plano anterior ("Tudo do Essencial, e mais"); nulo no primeiro. */
  base: string | null;
  items: string[];
}

/** O que cada plano libera: o primeiro lista o que tem; os outros, o que acrescentam ao anterior. */
export function unlocks(plans: Plan[], groups: Group[] = visibleGroups(plans)): Unlocks[] {
  const rows = groups.flatMap((group) => group.rows);
  return plans.map((plan, index) => {
    const previous = index > 0 ? plans[index - 1] : null;
    const items = rows.flatMap((row) => {
      const cell = row.cell(plan);
      if (!cell || cell.kind === "no") return [];
      const before = previous ? row.cell(previous) : null;
      if (previous && before && before.rank >= cell.rank) return [];
      return [row.unlock(cell)];
    });
    return { base: previous ? previous.name : null, items };
  });
}

export type Interval = "MONTHLY" | "YEARLY";

export function recurringPrice(plan: Plan, interval: Interval): PlanPrice | undefined {
  return plan.prices.find(
    (price) => price.available && price.billing_interval === interval && price.billing_model === "RECURRING",
  );
}

/** A chave Mensal/Anual só aparece se todos os planos tiverem os dois preços. */
export function hasYearlyOption(plans: Plan[]): boolean {
  return plans.length > 0 && plans.every((plan) => recurringPrice(plan, "MONTHLY") && recurringPrice(plan, "YEARLY"));
}

/** Planos com preço, do mais barato ao mais caro pelo valor mensal (ou o primeiro disponível). */
export function orderPlans(plans: Plan[]): Plan[] {
  const reference = (plan: Plan) => {
    const price = recurringPrice(plan, "MONTHLY") ?? plan.prices.find((item) => item.available);
    return price ? Number(price.total_amount) : Number.POSITIVE_INFINITY;
  };
  return plans.filter((plan) => Number.isFinite(reference(plan))).sort((a, b) => reference(a) - reference(b));
}
