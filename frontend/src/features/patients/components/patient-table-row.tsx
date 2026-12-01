import { Mail, Phone } from "lucide-react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { PatientActionsMenu } from "./patient-actions-menu";
import {
  PATIENT_STATUS_VARIANT,
  patientInitials,
  patientPayerLabel,
} from "./patient-list-config";
import type { PatientListItem } from "./patient-list-item";

interface RowProps {
  patient: PatientListItem;
  canManage: boolean;
  canAccessRecords: boolean;
  reminderPending: boolean;
  onReminderChange: (enabled: boolean) => void;
  onEdit: () => void;
  onDeactivate: () => void;
  onRestore: () => void;
  onRemove: () => void;
  onRegistrationLink: () => void;
  onSendForm: () => void;
  onExport: () => void;
}

function ReminderSwitch({
  patient,
  disabled,
  pending,
  onChange,
}: {
  patient: PatientListItem;
  disabled: boolean;
  pending: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const enabled = Boolean(patient.reminders_enabled);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={`Lembretes de ${patient.display_name}`}
      disabled={disabled || pending}
      onClick={(event) => {
        event.stopPropagation();
        onChange(!enabled);
      }}
      className={`relative inline-flex h-6 w-10 rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-45 ${
        enabled ? "border-success bg-success" : "border-border bg-secondary"
      }`}
    >
      <span
        className={`mt-0.5 h-4 w-4 rounded-full bg-background shadow-sm transition-transform ${
          enabled ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function ActionMenu(props: RowProps) {
  return (
    <PatientActionsMenu
      patient={props.patient}
      canManage={props.canManage}
      canAccessRecords={props.canAccessRecords}
      onEdit={props.onEdit}
      onDeactivate={props.onDeactivate}
      onRestore={props.onRestore}
      onRemove={props.onRemove}
      onRegistrationLink={props.onRegistrationLink}
      onSendForm={props.onSendForm}
      onExport={props.onExport}
    />
  );
}

function getPatientAvatarStyle(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % 4;
  const styles = [
    "bg-primary-soft text-primary",
    "bg-success-soft text-success",
    "bg-info-soft text-info",
    "bg-warning-soft text-warning",
  ];
  return styles[index];
}

const shortDate = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
const shortTime = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** "há 3 dias", "há 2 meses": distância até hoje, sem hora. */
export function sinceLabel(value?: string | null) {
  if (!value) return null;
  const days = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 86_400_000));
  if (days === 0) return "hoje";
  if (days === 1) return "ontem";
  if (days < 30) return `há ${days} dias`;
  const months = Math.round(days / 30);
  return months <= 1 ? "há 1 mês" : `há ${months} meses`;
}

function NextSession({ patient }: { patient: PatientListItem }) {
  if (!patient.next_session) {
    return <span className="text-[13px] text-muted-foreground">Nenhuma marcada</span>;
  }
  const date = new Date(patient.next_session);
  const confirmed = patient.next_session_status === "confirmed";
  return (
    <span className="grid justify-items-start gap-1">
      <b className="font-mono text-[12.5px] font-medium">
        {shortDate.format(date).replace(".", "")} · {shortTime.format(date)}
      </b>
      {patient.next_session_status && (
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs before:size-1.5 before:rounded-full before:bg-current",
            confirmed ? "bg-primary-soft text-primary" : "bg-warning-soft text-warning",
          )}
        >
          {confirmed ? "Confirmada" : "Sem confirmação"}
        </span>
      )}
    </span>
  );
}

function FollowUp({ patient }: { patient: PatientListItem }) {
  const done = patient.total_sessions ?? 0;
  const missed = patient.missed_sessions ?? 0;
  const total = done + missed;
  if (!total) return <span className="text-[13px] text-muted-foreground">Sem sessões ainda</span>;
  return (
    <span className="grid min-w-[120px] gap-1.5">
      <span className="text-[13px]">
        {done} {done === 1 ? "sessão" : "sessões"}
        {missed ? ` · ${missed} ${missed === 1 ? "falta" : "faltas"}` : ""}
      </span>
      <span className="flex h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
        <i className="block h-full bg-success" style={{ width: `${(done / total) * 100}%` }} />
        <i className="block h-full bg-danger" style={{ width: `${(missed / total) * 100}%` }} />
      </span>
    </span>
  );
}

function LastEvolution({ patient }: { patient: PatientListItem }) {
  if ((patient.pending_evolutions ?? 0) > 0) {
    const count = patient.pending_evolutions ?? 0;
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-warning-soft px-2.5 py-0.5 text-xs text-warning before:size-1.5 before:rounded-full before:bg-current">
        {count === 1 ? "Evolução pendente" : `${count} evoluções pendentes`}
      </span>
    );
  }
  const since = sinceLabel(patient.latest_evolution_at);
  return <span className="font-mono text-xs text-muted-foreground">{since ?? "—"}</span>;
}

export function PatientDesktopRow(props: RowProps & { clinical: boolean }) {
  const router = useRouter();
  const patient = props.patient;
  const details = [patient.tags?.[0], patient.modality === "online" ? "Vídeo" : null].filter(Boolean) as string[];

  return (
    <tr className="group transition-colors hover:bg-secondary/60">
      <td className="px-4 py-3">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className={cn(
              "grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-semibold",
              getPatientAvatarStyle(patient.display_name),
            )}
          >
            {patientInitials(patient.display_name)}
          </span>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => router.push(`/dashboard/patients/${patient.id}`)}
              className="block max-w-52 truncate text-left text-sm font-medium text-foreground transition hover:text-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {patient.display_name}
            </button>
            {details.length > 0 ? (
              <span className="mt-1 flex flex-wrap gap-1">
                {details.map((item) => (
                  <span key={item} className="rounded-md bg-secondary px-1.5 text-xs text-muted-foreground">
                    {item}
                  </span>
                ))}
              </span>
            ) : (
              <p className="mt-0.5 text-xs text-muted-foreground">{patient.masked_cpf}</p>
            )}
          </div>
        </div>
      </td>
      {props.clinical ? (
        <>
          <td className="px-3 py-3"><NextSession patient={patient} /></td>
          <td className="px-3 py-3"><FollowUp patient={patient} /></td>
          <td className="px-3 py-3"><LastEvolution patient={patient} /></td>
        </>
      ) : (
        <>
          <td className="max-w-64 px-3 py-3">
            <p className="flex items-center gap-2 truncate text-sm text-foreground">
              <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              {patient.email || "E-mail não informado"}
            </p>
            <p className="mt-1 flex items-center gap-2 truncate font-mono text-xs text-muted-foreground">
              <Phone className="h-3.5 w-3.5 shrink-0" />
              {patient.phone || "Telefone não informado"}
            </p>
          </td>
          <td className="px-3 py-3"><NextSession patient={patient} /></td>
        </>
      )}
      <td className="max-w-48 px-3 py-3 text-sm text-foreground">
        <span className="block truncate">{patientPayerLabel(patient)}</span>
      </td>
      <td className="px-3 py-3">
        <ReminderSwitch
          patient={patient}
          disabled={!props.canManage}
          pending={props.reminderPending}
          onChange={props.onReminderChange}
        />
      </td>
      <td className="px-3 py-3">
        <Badge variant={PATIENT_STATUS_VARIANT[patient.status]}>{patient.status_display}</Badge>
      </td>
      <td className="px-3 py-3 text-right">
        <ActionMenu {...props} />
      </td>
    </tr>
  );
}

export function PatientMobileCard(props: RowProps) {
  const router = useRouter();
  const patient = props.patient;

  return (
    <article className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className={cn(
              "grid h-10 w-10 shrink-0 place-items-center rounded-full border text-xs font-bold",
              getPatientAvatarStyle(patient.display_name),
            )}
          >
            {patientInitials(patient.display_name)}
          </span>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => router.push(`/dashboard/patients/${patient.id}`)}
              className="block max-w-48 truncate text-left text-sm font-medium text-foreground transition hover:text-primary focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            >
              {patient.display_name}
            </button>
            <p className="mt-1 text-xs text-muted-foreground">
              {patient.masked_cpf}
            </p>
          </div>
        </div>
        <ActionMenu {...props} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Idade
          </p>
          <p className="mt-1 text-foreground">
            {typeof patient.age === "number"
              ? `${patient.age} anos`
              : "Não informada"}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Pagador
          </p>
          <p className="mt-1 truncate text-foreground">
            {patientPayerLabel(patient)}
          </p>
        </div>
        <div className="col-span-2 min-w-0">
          <p className="text-xs font-semibold uppercase text-muted-foreground">
            Contato
          </p>
          <p className="mt-1 truncate text-foreground">
            {patient.phone || "Telefone não informado"}
          </p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {patient.email || "E-mail não informado"}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
        <Badge variant={PATIENT_STATUS_VARIANT[patient.status]}>
          {patient.status_display}
        </Badge>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Lembrete</span>
          <ReminderSwitch
            patient={patient}
            disabled={!props.canManage}
            pending={props.reminderPending}
            onChange={props.onReminderChange}
          />
        </div>
      </div>
    </article>
  );
}
