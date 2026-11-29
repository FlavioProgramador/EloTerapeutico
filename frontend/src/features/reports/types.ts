export type ReportTab =
  | "appointments"
  | "patients"
  | "financial"
  | "online-scheduling"
  | "indicators";

export interface PeriodPayload {
  start_date: string;
  end_date: string;
}

export interface ChartPoint {
  label: string;
  value: number;
  key?: string;
  month?: string;
}

export interface MonthlyEvolutionPoint {
  month: string;
  label: string;
  completed: number;
  cancelled: number;
  missed: number;
}

export interface ReportTable<T> {
  count: number;
  page: number;
  page_size: number;
  results: T[];
}

export interface AppointmentRow {
  id: number;
  date: string;
  start_time: string;
  end_time: string;
  patient: string;
  professional: string;
  status: string;
  status_display: string;
  room: string;
  insurance: string;
  amount: number;
}

export interface AppointmentsReport {
  period: PeriodPayload;
  kpis: {
    total: number;
    attendance_rate: number;
    cancellation_rate: number;
    miss_rate: number;
  };
  charts: {
    status_distribution: ChartPoint[];
    by_room: ChartPoint[];
    by_insurance: ChartPoint[];
    busy_hours: ChartPoint[];
    /** Sessões por dia da semana (0 = segunda) e faixa de duas horas. */
    weekday_hours?: Array<{ weekday: number; label: string; value: number }>;
    monthly_evolution: MonthlyEvolutionPoint[];
  };
  table: ReportTable<AppointmentRow>;
}

export interface PatientRiskRow {
  id: number;
  patient: string;
  professional: string;
  last_appointment: string | null;
  next_appointment: string | null;
  days_without_appointment: number;
  status: string;
  status_display: string;
  contact: string | null;
}

export interface PatientsReport {
  period: PeriodPayload;
  kpis: {
    active_patients: number;
    new_patients: number;
    evasion_risk: number;
    retention_rate: number;
  };
  charts: {
    new_patients_by_month: ChartPoint[];
    active_vs_inactive: ChartPoint[];
    patients_by_professional: ChartPoint[];
    age_distribution: ChartPoint[];
  };
  risk: ReportTable<PatientRiskRow>;
}

export interface FinancialTransactionRow {
  id: number;
  date: string;
  type: string;
  type_display: string;
  description: string;
  patient: string;
  category: string;
  category_display: string;
  insurance: string;
  amount: number;
  paid_amount: number;
  outstanding_amount: number;
  status: string;
  status_display: string;
  due_date: string | null;
  paid_at: string | null;
}

export interface DelinquencyRow {
  patient: string;
  value: number;
  titles: number;
  days_overdue: number;
}

export interface FinancialReport {
  period: PeriodPayload;
  kpis: {
    overdue_titles: number;
    overdue_value: number;
    operational_result: number;
    projected_revenue_3m: number;
  };
  delinquency_by_patient: DelinquencyRow[];
  revenue_by_insurance: ChartPoint[];
  dre: {
    gross_revenue: number;
    cancellations: number;
    net_revenue: number;
    expenses: number;
    operational_result: number;
  };
  projection: {
    monthly_active: number;
    package_remaining: number;
    projected_total_3m: number;
    series: ChartPoint[];
  };
  transactions: ReportTable<FinancialTransactionRow>;
}

interface StatusShare {
  count: number;
  percentage: number;
}

export interface OnlineSchedulingReport {
  period: PeriodPayload;
  enabled: boolean;
  kpis: {
    views: number;
    unique_views: number;
    requests: number;
    pending_requests: number;
    conversion_rate: number;
    average_approval_minutes: number;
  };
  statuses: {
    approved: StatusShare;
    pending: StatusShare;
    rejected: StatusShare;
  };
}
