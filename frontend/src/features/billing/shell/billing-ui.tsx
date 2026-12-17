import Link from "next/link";

const DANGER_STATUSES = ["OVERDUE", "PAST_DUE", "SUSPENDED", "FAILED", "CHARGEBACK"];
const SUCCESS_STATUSES = ["ACTIVE", "CONFIRMED", "RECEIVED", "PAID"];

export function BillingHeader({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <Badge>Assinaturas</Badge>
      <h1 className="mt-4 text-3xl font-bold text-foreground">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

export function Badge({ children, status }: { children: React.ReactNode; status?: string }) {
  const danger = status && DANGER_STATUSES.includes(status);
  const success = status && SUCCESS_STATUSES.includes(status);
  return (
    <span
      className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold ${danger ? "border-danger/20 bg-danger-soft text-danger" : success ? "border-success/20 bg-success-soft text-success" : "border-primary/20 bg-primary/10 text-primary"}`}
    >
      {children}
    </span>
  );
}

export function Alert({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
      {children}
    </div>
  );
}

export function Success({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-success/20 bg-success-soft px-4 py-3 text-sm font-semibold text-success">
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionHref,
  actionLabel,
}: {
  title: string;
  description: string;
  actionHref?: string;
  actionLabel?: string;
}) {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-card p-8 text-center">
      <h2 className="text-lg font-bold text-foreground">{title}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">{description}</p>
      {actionHref && actionLabel && (
        <Link
          href={actionHref}
          className="mt-5 inline-flex rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
        >
          {actionLabel}
        </Link>
      )}
    </div>
  );
}

export function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border bg-muted/40 px-4 py-3">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-semibold text-foreground">{value}</dd>
    </div>
  );
}

export function Metric({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="rounded-3xl border border-border bg-card p-5 shadow-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-2 text-2xl font-extrabold ${danger ? "text-danger" : "text-foreground"}`}>{value}</p>
    </div>
  );
}
