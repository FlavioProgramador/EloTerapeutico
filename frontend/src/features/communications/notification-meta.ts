/**
 * Regras de apresentação das notificações internas, sem dependência de React,
 * para poderem ser testadas com `node --test`.
 */

export type NotificationCategoryKey =
  | "agenda"
  | "patients"
  | "records"
  | "documents"
  | "financial"
  | "billing"
  | "communications"
  | "forms"
  | "security"
  | "system";

export type NotificationChannelKey = "in_app" | "email";

export const NOTIFICATION_CATEGORIES: Array<{
  value: NotificationCategoryKey;
  label: string;
  description: string;
}> = [
  {
    value: "agenda",
    label: "Agenda",
    description: "Confirmações e cancelamentos pelo link do paciente e mudanças feitas pela equipe.",
  },
  {
    value: "financial",
    label: "Financeiro",
    description: "Pagamentos registrados pela equipe e cobranças vencidas.",
  },
  {
    value: "forms",
    label: "Formulários",
    description: "Formulários respondidos pelos pacientes.",
  },
  {
    value: "documents",
    label: "Documentos",
    description: "Documentos gerados com a sua assinatura por outra pessoa da equipe.",
  },
  {
    value: "communications",
    label: "Comunicação",
    description: "Mensagens para pacientes que não puderam ser enviadas.",
  },
  {
    value: "billing",
    label: "Assinatura",
    description: "Fim do período de teste, pagamentos e situação do seu plano no Elo.",
  },
  {
    value: "security",
    label: "Segurança",
    description: "Novos acessos, troca de senha e verificação em duas etapas.",
  },
  {
    value: "patients",
    label: "Pacientes",
    description: "Avisos administrativos sobre cadastros de pacientes.",
  },
  {
    value: "records",
    label: "Prontuário",
    description: "Avisos administrativos do prontuário, sem conteúdo clínico.",
  },
  {
    value: "system",
    label: "Sistema",
    description: "Novidades e avisos gerais do Elo.",
  },
];

const CATEGORY_LABELS = Object.fromEntries(
  NOTIFICATION_CATEGORIES.map((item) => [item.value, item.label]),
) as Record<NotificationCategoryKey, string>;

export function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category as NotificationCategoryKey] ?? "Sistema";
}

/**
 * Resumo exibido no sino. O sino fica visível a quem estiver perto da tela,
 * então não mostra o título nem a mensagem gravados: só um rótulo fixo do tipo
 * de evento. O texto completo aparece na central de notificações.
 */
const EVENT_SUMMARIES: Record<string, string> = {
  "appointment.confirmed_by_patient": "Paciente confirmou uma sessão",
  "appointment.cancel_requested": "Paciente pediu para cancelar uma sessão",
  "appointment.reschedule_requested": "Paciente pediu para remarcar uma sessão",
  "appointment.created_by_team": "A equipe agendou uma sessão para você",
  "appointment.rescheduled_by_team": "A equipe remarcou uma sessão sua",
  "appointment.cancelled_by_team": "A equipe cancelou uma sessão sua",
  "forms.submitted": "Um formulário foi respondido",
  "document.signed": "Um documento foi assinado em seu nome",
  "financial.payment_received": "A equipe registrou um pagamento",
  "financial.charge_overdue": "Uma cobrança venceu",
  "communications.failed": "Uma mensagem não pôde ser enviada",
  "communications.channel_test": "Teste do canal interno",
  "billing.trial_ending": "Seu período de teste está acabando",
  "billing.trial_expired": "Seu período de teste terminou",
  "billing.subscription_active": "Sua assinatura está ativa",
  "billing.subscription_past_due": "Pagamento da assinatura em atraso",
  "billing.subscription_suspended": "Sua assinatura foi suspensa",
  "billing.subscription_canceled": "Sua assinatura foi cancelada",
  "billing.subscription_expired": "Sua assinatura expirou",
  "security.new_login": "Novo acesso à sua conta",
  "security.password_changed": "A senha da conta foi alterada",
  "security.mfa_enabled": "Verificação em duas etapas ativada",
  "security.mfa_disabled": "Verificação em duas etapas desativada",
};

export function notificationSummary(notificationType: string, category: string): string {
  return EVENT_SUMMARIES[notificationType] ?? `Nova atualização em ${categoryLabel(category)}`;
}

/** Só aceita rotas internas do próprio app (evita `javascript:` e links externos). */
export function safeInternalHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const value = url.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  return value;
}

const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
const fullDay = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function dayDiff(date: Date, now: Date) {
  return Math.round((startOfDay(now).getTime() - startOfDay(date).getTime()) / 86_400_000);
}

/** "agora", "há 5 min", "há 3 h", "ontem às 14:30", "25/11 às 09:00". */
export function relativeTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const days = dayDiff(date, now);
  if (days === 0) return `há ${Math.floor(minutes / 60)} h`;
  if (days === 1) return `ontem às ${time.format(date)}`;
  return `${dayMonth.format(date)} às ${time.format(date)}`;
}

/** Rótulo do agrupamento por dia na central: "Hoje", "Ontem" ou a data por extenso. */
export function dayGroupLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = dayDiff(date, now);
  if (days === 0) return "Hoje";
  if (days === 1) return "Ontem";
  const label = fullDay.format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export interface CategoryPreferenceInput {
  in_app_enabled: boolean;
  email_enabled: boolean;
  category_preferences: Partial<Record<string, Partial<Record<string, boolean>>>>;
  locked_channels?: Partial<Record<string, string[]>>;
}

export function isChannelLocked(
  preferences: Pick<CategoryPreferenceInput, "locked_channels">,
  category: NotificationCategoryKey,
  channel: NotificationChannelKey,
): boolean {
  return Boolean(preferences.locked_channels?.[category]?.includes(channel));
}

/** Mesma regra do backend: a escolha da categoria vence o padrão geral do canal. */
export function channelEnabled(
  preferences: CategoryPreferenceInput,
  category: NotificationCategoryKey,
  channel: NotificationChannelKey,
): boolean {
  if (isChannelLocked(preferences, category, channel)) return true;
  const value = preferences.category_preferences?.[category]?.[channel];
  if (typeof value === "boolean") return value;
  return channel === "in_app" ? preferences.in_app_enabled : preferences.email_enabled;
}

export type PreferenceMatrix = Record<NotificationCategoryKey, Record<NotificationChannelKey, boolean>>;

export function buildPreferenceMatrix(preferences: CategoryPreferenceInput): PreferenceMatrix {
  return Object.fromEntries(
    NOTIFICATION_CATEGORIES.map(({ value }) => [
      value,
      {
        in_app: channelEnabled(preferences, value, "in_app"),
        email: channelEnabled(preferences, value, "email"),
      },
    ]),
  ) as PreferenceMatrix;
}
