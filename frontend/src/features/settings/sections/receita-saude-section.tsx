"use client";

import * as React from "react";
import Link from "next/link";
import { CircleCheck, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { SwitchRow } from "@/components/ui/form-kit";
import { CarneLeaoModal } from "@/features/financeiro/components/carne-leao-modal";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass } from "@/lib/form-styles";
import { isValidCpfOrCnpj, maskCpfCnpj, onlyDigits } from "@/lib/masks";

import { useClinicProfessional, useUpdateClinicProfessional, type ClinicProfessional } from "../clinic";
import { Field, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import { useReceitaSaude, useUpdateReceitaSaude, type ReceitaSaude } from "../fiscal";

export function ReceitaSaudeSection() {
  const receita = useReceitaSaude();
  const professional = useClinicProfessional(receita.isSuccess);
  const [fileOpen, setFileOpen] = React.useState(false);
  if (receita.isLoading || (receita.isSuccess && professional.isLoading)) return <SectionSkeleton />;
  if (receita.isError || professional.isError || !receita.data || !professional.data) {
    return (
      <SectionError
        message={getPublicErrorMessage(receita.error ?? professional.error, "Não foi possível carregar o Receita Saúde.")}
        onRetry={() => {
          void receita.refetch();
          void professional.refetch();
        }}
      />
    );
  }
  const data = receita.data;
  return (
    <div className="grid gap-5">
      <UsageCard data={data} />
      {data.enabled ? (
        <>
          <IssuerCard data={data} professional={professional.data} />
          <PatientsCard data={data} />
          <SettingsCard
            title="Arquivo do mês"
            description="Você baixa o arquivo, importa no Carnê-Leão Web e a Receita emite os recibos. O Elo não acessa o e-CAC nem pede sua senha."
          >
            <Button variant="outline" leftIcon={<FileSpreadsheet className="size-4" />} onClick={() => setFileOpen(true)}>
              Preparar arquivo
            </Button>
          </SettingsCard>
        </>
      ) : null}
      <CarneLeaoModal open={fileOpen} onClose={() => setFileOpen(false)} />
    </div>
  );
}

function UsageCard({ data }: { data: ReceitaSaude }) {
  const update = useUpdateReceitaSaude();
  return (
    <SettingsCard title="Receita Saúde" description="Para quem atende como pessoa física. A escolha vale só para você.">
      <SwitchRow
        checked={data.enabled}
        onChange={(enabled) =>
          update.mutate(
            { enabled },
            { onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar.")) },
          )
        }
        title="Emito recibos pelo Receita Saúde"
        description="Uma cobrança tem um documento só: recibo ou nota fiscal."
      />
    </SettingsCard>
  );
}

function IssuerCard({ data, professional }: { data: ReceitaSaude; professional: ClinicProfessional }) {
  const updateProfessional = useUpdateClinicProfessional();
  const updateReceita = useUpdateReceitaSaude();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const source = React.useMemo(
    () => ({ cpf: professional.cpf, crp_number: professional.crp_number, occupation: data.occupation }),
    [professional, data.occupation],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  useReportDirty("receita-saude", dirty);
  if (!form) return null;
  const saving = updateProfessional.isPending || updateReceita.isPending;
  const ready = Boolean(professional.cpf && professional.crp_number);

  async function save() {
    if (!form) return;
    if (form.cpf && (onlyDigits(form.cpf).length !== 11 || !isValidCpfOrCnpj(form.cpf))) {
      setErrors({ cpf: "CPF inválido." });
      return;
    }
    setErrors({});
    try {
      await updateProfessional.mutateAsync({ ...professional, cpf: form.cpf, crp_number: form.crp_number.trim() });
      await updateReceita.mutateAsync({ occupation: form.occupation });
      toast.success("Emissor salvo.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  return (
    <SettingsCard
      title="Quem emite"
      description="Seu CPF precisa ser o mesmo do login no Carnê-Leão."
      action={
        <span className={ready ? "rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success" : "rounded-full bg-warning-soft px-2.5 py-1 text-xs font-medium text-warning"}>
          {ready ? "Pronto" : "Falta preencher"}
        </span>
      }
    >
      <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-3">
        <legend className="sr-only">Emissor</legend>
        <Field label="CPF" error={errors.cpf}>
          {(props) => (
            <input {...props} inputMode="numeric" maxLength={14} className={fieldControlClass} value={form.cpf} onChange={(e) => set("cpf", maskCpfCnpj(e.target.value).slice(0, 14))} />
          )}
        </Field>
        <Field label="Profissão" error={errors.occupation}>
          {(props) => (
            <select {...props} className={fieldSelectClass} value={form.occupation} onChange={(e) => set("occupation", e.target.value)}>
              {data.occupations.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Registro profissional" error={errors.crp_number}>
          {(props) => (
            <input {...props} maxLength={24} placeholder="CRP 06/123456" className={fieldControlClass} value={form.crp_number} onChange={(e) => set("crp_number", e.target.value)} />
          )}
        </Field>
      </fieldset>
      <SaveBar
        dirty={dirty}
        saving={saving}
        onSave={() => void save()}
        onDiscard={() => {
          discard();
          setErrors({});
        }}
      />
    </SettingsCard>
  );
}

function PatientsCard({ data }: { data: ReceitaSaude }) {
  const hidden = data.patients_total - data.patients.length;
  return (
    <SettingsCard title="CPF dos pacientes" description="Sem CPF válido de quem pagou e de quem foi atendido, a Receita não aceita o recibo.">
      {data.patients.length === 0 ? (
        <p className="flex items-center gap-2 text-sm">
          <CircleCheck className="size-4 text-success" aria-hidden="true" /> Seus pacientes ativos estão com o CPF em dia.
        </p>
      ) : (
        <>
          <p className="text-sm font-medium">
            {data.patients_total} {data.patients_total === 1 ? "paciente precisa" : "pacientes precisam"} de CPF
          </p>
          <ul className="mt-2 grid max-h-80 gap-1 overflow-y-auto">
            {data.patients.map((patient) => (
              <li key={patient.id}>
                <Link
                  href={`/dashboard/patients/${patient.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{patient.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {patient.who === "patient" ? "CPF do paciente" : "CPF de quem paga"}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs font-medium text-primary">Completar</span>
                </Link>
              </li>
            ))}
          </ul>
          {hidden > 0 ? (
            <Link href="/dashboard/patients" className="mt-2 inline-block text-sm font-medium text-primary hover:underline">
              Ver outros {hidden} em Pacientes
            </Link>
          ) : null}
        </>
      )}
    </SettingsCard>
  );
}
