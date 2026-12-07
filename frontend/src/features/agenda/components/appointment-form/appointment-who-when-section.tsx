import { AlertCircle, BellOff, Clock, Loader2, Mail, Phone, RotateCw, Settings2 } from "lucide-react";

import { PatientCombobox } from "@/features/patients/components/patient-combobox";
import type { PatientProfessionalOption } from "@/features/patients/types/patient-form.types";
import { cn } from "@/lib/utils";
import { localClock } from "../../lib/agenda-rules";
import type { TimeSlot } from "../../types";
import { Field, SectionLabel, fieldClass } from "../agenda-ui";
import type {
  AppointmentFormSetter,
  AppointmentFormState,
  SelectedPatient,
} from "./appointment-form.types";

interface AppointmentWhoWhenSectionProps {
  form: AppointmentFormState;
  setForm: AppointmentFormSetter;
  selectedPatient: SelectedPatient | null;
  onPatientChange: (patientId: number | undefined, patient?: SelectedPatient) => void;
  patientError?: string;
  professionals: PatientProfessionalOption[];
  slots: TimeSlot[];
  loadingSlots: boolean;
  slotsError: boolean;
  onRetrySlots: () => void;
  selectedSlotStart?: string;
  dayOff: boolean;
  showTherapistField: boolean;
  onApplySlot: (value: string) => void;
  onOpenPreferences?: () => void;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function SelectedPatientCard({ patient }: { patient: SelectedPatient }) {
  const name = patient.social_name || patient.display_name || patient.full_name;
  const phone = patient.whatsapp || patient.phone;
  return (
    <div
      aria-live="polite"
      className="flex items-start gap-3 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5"
    >
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/15 text-[13px] font-semibold text-primary"
      >
        {initials(name)}
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="truncate font-medium">{name}</p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {patient.masked_cpf ? <span>CPF {patient.masked_cpf}</span> : null}
          {phone ? (
            <span className="inline-flex items-center gap-1">
              <Phone aria-hidden="true" className="size-3" />
              {phone}
            </span>
          ) : null}
          {patient.email ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <Mail aria-hidden="true" className="size-3" />
              <span className="truncate">{patient.email}</span>
            </span>
          ) : null}
          {!phone && !patient.email && !patient.masked_cpf ? <span>Sem contato cadastrado</span> : null}
        </p>
        {patient.reminders_enabled === false ? (
          <p className="mt-1 inline-flex items-center gap-1 text-xs text-warning">
            <BellOff aria-hidden="true" className="size-3" />
            Lembretes desativados para este paciente
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function AppointmentWhoWhenSection({
  form,
  setForm,
  selectedPatient,
  onPatientChange,
  patientError,
  professionals,
  slots,
  loadingSlots,
  slotsError,
  onRetrySlots,
  selectedSlotStart,
  dayOff,
  showTherapistField,
  onApplySlot,
  onOpenPreferences,
}: AppointmentWhoWhenSectionProps) {
  return (
    <section className="space-y-3">
      <SectionLabel>Quem e quando</SectionLabel>
      <PatientCombobox
        value={form.patient}
        onChange={(id, patient) => onPatientChange(id, patient as SelectedPatient | undefined)}
        label="Paciente"
        placeholder="Nome, CPF, e-mail ou telefone"
        required
        error={patientError}
      />
      {selectedPatient ? <SelectedPatientCard patient={selectedPatient} /> : null}

      {showTherapistField && (
        <Field label="Profissional responsável *">
          <select
            value={form.therapist}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                therapist: event.target.value,
              }))
            }
            className={fieldClass}
            required
          >
            <option value="">Selecione</option>
            {professionals.map((professional) => (
              <option key={professional.id} value={professional.id}>
                {professional.full_name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Data *">
          <input
            type="date"
            value={form.date}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                date: event.target.value,
              }))
            }
            className={fieldClass}
            required
          />
        </Field>
        <Field label="Horário *">
          <input
            type="time"
            value={form.time}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                time: event.target.value,
              }))
            }
            className={fieldClass}
            required
          />
        </Field>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span id="free-slots-label" className="text-[13px] font-medium">
            Horários livres sugeridos
          </span>
          {onOpenPreferences ? (
            <button
              type="button"
              onClick={onOpenPreferences}
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-muted-foreground transition hover:bg-secondary hover:text-foreground"
            >
              <Settings2 aria-hidden="true" className="size-3.5" />
              Expediente
            </button>
          ) : null}
        </div>
        {loadingSlots ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
            <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
            Buscando horários livres...
          </p>
        ) : slotsError ? (
          <p className="flex flex-wrap items-center gap-2 text-xs text-danger" role="alert">
            <AlertCircle aria-hidden="true" className="size-3.5" />
            Não foi possível consultar a disponibilidade.
            <button type="button" onClick={onRetrySlots} className="inline-flex items-center gap-1 font-medium underline">
              <RotateCw aria-hidden="true" className="size-3" /> Tentar de novo
            </button>
          </p>
        ) : slots.length ? (
          <div role="group" aria-labelledby="free-slots-label" className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
            {slots.map((slot) => {
              const active = slot.start_datetime === selectedSlotStart;
              return (
                <button
                  key={slot.start_datetime}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onApplySlot(slot.start_datetime)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-xs transition",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card hover:border-border-strong hover:bg-secondary",
                  )}
                >
                  <Clock aria-hidden="true" className="size-3" />
                  {localClock(slot.start_datetime)}–{localClock(slot.end_datetime)}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
            {dayOff
              ? "Este dia está fora do seu expediente. Escolha outra data ou ajuste o expediente."
              : "Nenhum horário livre nesta data dentro do expediente. Você ainda pode digitar um horário."}
          </p>
        )}
      </div>
    </section>
  );
}
