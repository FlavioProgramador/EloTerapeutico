/** Contrato de `GET reports/overview/` (ver apps/reports/services/overview.py). */

export type OverviewDays = 7 | 30 | 90 | 365;

export interface AgendaDay {
  date: string;
  done: number;
  missed: number;
  marked: number;
}

export interface FinanceDay {
  date: string;
  /** Valores monetários chegam como string decimal ("150.00"). */
  income: string;
  pending: string;
}

export interface OverviewPaymentMethod {
  method: string;
  label: string;
  amount: string;
  count: number;
}

export interface OverviewActivity {
  kind: "payment" | "appointment" | "form";
  area: "finances" | "scheduling" | "forms";
  status: string;
  subject: string;
  detail: string;
  amount: string | null;
  at: string;
}

export interface PatientRequest {
  id: number;
  patient: string;
  start_time: string;
  response: "cancel_requested" | "reschedule_requested";
  note: string;
  answered_at: string | null;
}

export interface DashboardOverview {
  period: {
    days: OverviewDays;
    start: string;
    end: string;
    prior_start: string;
    prior_end: string;
  };
  /** `null` quando o papel não tem acesso à agenda. */
  agenda: {
    /** Período anterior + período atual, um item por dia, em ordem. */
    daily: AgendaDay[];
    month: { marked: number; done: number };
    today: { total: number; online: number };
    tomorrow_unconfirmed: {
      count: number;
      items: Array<{ id: number; patient: string; start_time: string }>;
    };
    /** Próximas sessões em que o paciente pediu para remarcar ou avisou que não vai. */
    patient_requests?: {
      count: number;
      items: PatientRequest[];
    };
  } | null;
  /** `null` quando o papel não tem acesso ao financeiro. */
  finances: {
    daily: FinanceDay[];
    payment_methods: OverviewPaymentMethod[];
    overdue: { count: number; amount: string };
  } | null;
  activity: OverviewActivity[];
  /** Só para proprietário e terapeuta com assinatura ativa. */
  plan: { name: string; patients: number; max_patients: number | null } | null;
}
