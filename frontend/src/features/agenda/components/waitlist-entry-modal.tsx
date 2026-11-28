"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { ChipGroup, FieldHint, FieldLabel, fieldSelectClass, fieldTextareaClass } from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import { PatientCombobox } from "@/features/patients/components/patient-combobox";
import { usePatientProfessionals } from "@/features/patients/hooks/use-patients";
import { cn } from "@/lib/utils";

import { WEEKDAYS, useSaveWaitlistEntry, type WaitlistEntry, type WaitlistPeriod } from "../hooks/use-waitlist";

const PERIODS: Array<{ value: WaitlistPeriod; label: string; hint: string }> = [
  { value: "any", label: "Qualquer", hint: "" },
  { value: "morning", label: "Manhã", hint: "até 12h" },
  { value: "afternoon", label: "Tarde", hint: "12h–18h" },
  { value: "evening", label: "Noite", hint: "depois das 18h" },
];

/** Pôr (ou ajustar) um paciente na lista de espera, com as preferências de horário. */
export function WaitlistEntryModal({
  open,
  entry,
  onClose,
}: {
  open: boolean;
  entry?: WaitlistEntry | null;
  onClose: () => void;
}) {
  if (!open) return null;
  return <EntryForm key={entry?.id ?? "new"} entry={entry ?? null} onClose={onClose} />;
}

function EntryForm({ entry, onClose }: { entry: WaitlistEntry | null; onClose: () => void }) {
  const professionals = usePatientProfessionals();
  const save = useSaveWaitlistEntry();
  const [patient, setPatient] = useState<number | undefined>(entry?.patient);
  const [therapist, setTherapist] = useState<string>(entry?.therapist ? String(entry.therapist) : "");
  const [weekdays, setWeekdays] = useState<number[]>(entry?.weekdays ?? []);
  const [period, setPeriod] = useState<WaitlistPeriod>(entry?.period ?? "any");
  const [modality, setModality] = useState<WaitlistEntry["modality"]>(entry?.modality ?? "");
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [error, setError] = useState("");

  function toggleDay(day: number) {
    setWeekdays((current) => (current.includes(day) ? current.filter((d) => d !== day) : [...current, day].sort()));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!patient) {
      setError("Escolha o paciente.");
      return;
    }
    save.mutate(
      {
        id: entry?.id,
        data: { patient, therapist: therapist ? Number(therapist) : null, weekdays, period, modality, notes: notes.trim() },
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={entry ? "Preferências na lista de espera" : "Adicionar à lista de espera"}
      description="Quando abrir um horário que combine, o sistema sugere esta pessoa para o encaixe."
      className="max-w-lg"
    >
      <form onSubmit={submit} className="grid gap-5" noValidate>
        {entry ? (
          <p className="rounded-xl bg-secondary/60 px-3.5 py-2.5 text-sm font-medium">{entry.patient_name}</p>
        ) : (
          <PatientCombobox
            value={patient}
            onChange={(id) => {
              setPatient(id);
              setError("");
            }}
            label="Paciente"
            required
            error={error}
          />
        )}

        <div className="grid gap-1.5">
          <FieldLabel htmlFor="waitlist-therapist" optional>
            Profissional
          </FieldLabel>
          <select
            id="waitlist-therapist"
            value={therapist}
            onChange={(event) => setTherapist(event.target.value)}
            className={fieldSelectClass}
          >
            <option value="">Qualquer profissional</option>
            {(professionals.data ?? []).map((person) => (
              <option key={person.id} value={person.id}>
                {person.full_name}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[13px] font-medium">Dias que servem</legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((label, day) => (
              <button
                key={label}
                type="button"
                aria-pressed={weekdays.includes(day)}
                onClick={() => toggleDay(day)}
                className={cn(
                  "h-9 min-w-12 rounded-full border px-3 text-[13px] font-medium transition",
                  weekdays.includes(day)
                    ? "border-primary bg-primary-soft text-primary"
                    : "border-border bg-card text-muted-foreground hover:bg-secondary",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <FieldHint>Sem nenhum dia marcado, qualquer dia serve.</FieldHint>
        </fieldset>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-[13px] font-medium">Horário</legend>
          <ChipGroup
            label="Horário"
            value={period}
            onChange={(value) => setPeriod(value as WaitlistPeriod)}
            options={PERIODS.map((option) => ({
              value: option.value,
              label: option.hint ? `${option.label} (${option.hint})` : option.label,
            }))}
          />
        </fieldset>

        <div className="grid gap-1.5">
          <FieldLabel htmlFor="waitlist-modality" optional>
            Modalidade
          </FieldLabel>
          <select
            id="waitlist-modality"
            value={modality}
            onChange={(event) => setModality(event.target.value as WaitlistEntry["modality"])}
            className={fieldSelectClass}
          >
            <option value="">Presencial ou online</option>
            <option value="in_person">Só presencial</option>
            <option value="online">Só online</option>
          </select>
        </div>

        <div className="grid gap-1.5">
          <FieldLabel htmlFor="waitlist-notes" optional>
            Observação
          </FieldLabel>
          <textarea
            id="waitlist-notes"
            value={notes}
            maxLength={300}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Ex.: prefere sair do trabalho antes; pode encaixe com 1 dia de aviso"
            className={cn(fieldTextareaClass, "min-h-20")}
          />
          <FieldHint>Uso interno da equipe. Não escreva informações clínicas.</FieldHint>
        </div>

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" isLoading={save.isPending}>
            {entry ? "Salvar" : "Adicionar à lista"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
