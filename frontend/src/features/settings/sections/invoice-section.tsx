"use client";

import * as React from "react";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";

import { SwitchRow } from "@/components/ui/form-kit";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass } from "@/lib/form-styles";
import { isValidCpfOrCnpj, maskCpfCnpj, onlyDigits } from "@/lib/masks";

import { useClinic, useUpdateClinic, type Clinic, type TaxRegime } from "../clinic";
import { FiscalChecklist } from "../components/fiscal-checklist";
import { Field, ReadOnlyNotice, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import { useFiscalSettings, useUpdateFiscalSettings, type FiscalSettings } from "../fiscal";
import type { ChecklistId } from "../fiscal-rules";
import { TAX_REGIMES } from "./brazil";

const FIELD_OF: Partial<Record<ChecklistId, string>> = {
  document: "fiscal-document",
  city: "fiscal-city",
  regime: "fiscal-regime",
  service: "fiscal-service",
};

export function InvoiceSection() {
  const clinic = useClinic();
  const fiscal = useFiscalSettings();
  if (clinic.isLoading || fiscal.isLoading) return <SectionSkeleton />;
  if (clinic.isError || fiscal.isError || !clinic.data || !fiscal.data) {
    return (
      <SectionError
        message={getPublicErrorMessage(fiscal.error ?? clinic.error, "Não foi possível carregar a nota fiscal.")}
        onRetry={() => {
          void clinic.refetch();
          void fiscal.refetch();
        }}
      />
    );
  }
  return <InvoiceForm clinic={clinic.data} fiscal={fiscal.data} />;
}

function InvoiceForm({ clinic, fiscal }: { clinic: Clinic; fiscal: FiscalSettings }) {
  const updateClinic = useUpdateClinic();
  const updateFiscal = useUpdateFiscalSettings();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const source = React.useMemo(
    () => ({
      document: clinic.document,
      ibge_city_code: clinic.ibge_city_code,
      tax_regime: clinic.tax_regime,
      municipal_registration: clinic.municipal_registration,
      cnae: clinic.cnae,
      service_item: fiscal.service_item,
      national_code: fiscal.national_code,
      municipal_code: fiscal.municipal_code,
      iss_rate: (fiscal.iss_rate ?? "").replace(".", ","),
      description: fiscal.description,
    }),
    [clinic, fiscal],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  useReportDirty("invoice", dirty);
  if (!form) return null;
  const saving = updateClinic.isPending || updateFiscal.isPending;
  const canManage = fiscal.can_manage;

  async function save() {
    if (!form) return;
    const local: FieldErrors = {};
    if (form.document && !isValidCpfOrCnpj(form.document)) local.document = "CPF ou CNPJ inválido.";
    if (form.ibge_city_code && form.ibge_city_code.length !== 7) local.ibge_city_code = "O código IBGE tem 7 números.";
    if (form.cnae && onlyDigits(form.cnae).length !== 7) local.cnae = "O CNAE tem 7 números.";
    if (form.national_code && form.national_code.length !== 6) local.national_code = "O código nacional tem 6 números.";
    const rate = form.iss_rate.trim().replace(",", ".");
    if (rate && !(Number(rate) >= 0 && Number(rate) <= 5)) local.iss_rate = "O ISS vai de 0 a 5%.";
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error("Revise os campos destacados.");
      return;
    }
    try {
      await updateClinic.mutateAsync({
        document: form.document,
        ibge_city_code: form.ibge_city_code,
        tax_regime: form.tax_regime,
        municipal_registration: form.municipal_registration,
        cnae: form.cnae,
      });
      await updateFiscal.mutateAsync({
        service_item: form.service_item,
        national_code: form.national_code,
        municipal_code: form.municipal_code,
        iss_rate: rate || null,
        description: form.description.trim(),
      });
      toast.success("Dados da nota salvos.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  async function toggle(enabled: boolean) {
    if (!canManage) return;
    if (dirty) {
      toast.info("Salve as alterações antes de ativar.");
      return;
    }
    try {
      await updateFiscal.mutateAsync({ enabled });
      toast.success(enabled ? "Nota fiscal ativada. Registre as notas em Financeiro, Notas fiscais." : "Nota fiscal desativada.");
    } catch (error) {
      toast.error(fieldErrorsFrom(error).enabled ?? getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  function goTo(id: ChecklistId) {
    document.querySelector<HTMLElement>(`[data-step="${FIELD_OF[id]}"]`)?.focus();
  }

  return (
    <div className="grid gap-5">
      {!canManage ? <ReadOnlyNotice>Seu papel permite ver os dados da nota. Para alterar, peça ao proprietário ou administrador.</ReadOnlyNotice> : null}
      <SettingsCard
        title="Como funciona"
        description="O Elo organiza: reúne os dados, mostra o que falta emitir e guarda número, link e PDF. A emissão é feita por você no portal oficial. Não pedimos certificado nem senha."
        action={
          <a
            href="https://www.nfse.gov.br/EmissorNacional"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            Emissor Nacional <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        }
      >
        <fieldset disabled={!canManage || saving} className="grid gap-4">
          <legend className="sr-only">Ativação</legend>
          <SwitchRow
            checked={fiscal.enabled}
            onChange={(value) => void toggle(value)}
            title="A clínica emite nota fiscal"
            description="Uma cobrança tem um documento só: nota ou recibo do Receita Saúde."
          />
          <FiscalChecklist
            steps={fiscal.checklist}
            action={(id) =>
              FIELD_OF[id] && canManage ? (
                <button
                  type="button"
                  onClick={() => goTo(id)}
                  className="rounded-full px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Preencher
                </button>
              ) : null
            }
          />
        </fieldset>
      </SettingsCard>

      <fieldset disabled={!canManage || saving} className="grid gap-5">
        <legend className="sr-only">Dados da nota</legend>
        <SettingsCard title="Empresa" description="São os mesmos dados de Clínica. Na dúvida, confirme com a contabilidade.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="CNPJ ou CPF" error={errors.document}>
              {(props) => (
                <input {...props} data-step="fiscal-document" inputMode="numeric" className={fieldControlClass} value={form.document} onChange={(e) => set("document", maskCpfCnpj(e.target.value))} />
              )}
            </Field>
            <Field label="Regime tributário" error={errors.tax_regime}>
              {(props) => (
                <select {...props} data-step="fiscal-regime" className={fieldSelectClass} value={form.tax_regime} onChange={(e) => set("tax_regime", e.target.value as TaxRegime)}>
                  {TAX_REGIMES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              label="Código IBGE do município"
              error={errors.ibge_city_code}
              hint={
                <>
                  7 números.{" "}
                  <a href="https://www.ibge.gov.br/explica/codigos-dos-municipios.php" target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">
                    Buscar no IBGE
                  </a>
                </>
              }
            >
              {(props) => (
                <input {...props} data-step="fiscal-city" inputMode="numeric" maxLength={7} className={fieldControlClass} value={form.ibge_city_code} onChange={(e) => set("ibge_city_code", onlyDigits(e.target.value).slice(0, 7))} />
              )}
            </Field>
            <Field label="Inscrição municipal" optional error={errors.municipal_registration} hint="Alguns municípios exigem.">
              {(props) => (
                <input {...props} maxLength={30} className={fieldControlClass} value={form.municipal_registration} onChange={(e) => set("municipal_registration", e.target.value)} />
              )}
            </Field>
            <Field label="CNAE" optional error={errors.cnae}>
              {(props) => (
                <input {...props} inputMode="numeric" maxLength={10} className={fieldControlClass} value={form.cnae} onChange={(e) => set("cnae", e.target.value)} />
              )}
            </Field>
          </div>
        </SettingsCard>

        <SettingsCard title="Serviço" description="O que a nota descreve. Fica à mão na hora de emitir.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Item da lista de serviços" error={errors.service_item} className="sm:col-span-2">
              {(props) => (
                <select {...props} data-step="fiscal-service" className={fieldSelectClass} value={form.service_item} onChange={(e) => set("service_item", e.target.value)}>
                  <option value="">Selecione</option>
                  {fiscal.service_items.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Código de tributação nacional" optional error={errors.national_code} hint="6 números, como aparece no portal.">
              {(props) => (
                <input {...props} inputMode="numeric" maxLength={6} className={fieldControlClass} value={form.national_code} onChange={(e) => set("national_code", onlyDigits(e.target.value).slice(0, 6))} />
              )}
            </Field>
            <Field label="Código do município" optional error={errors.municipal_code}>
              {(props) => (
                <input {...props} maxLength={20} className={fieldControlClass} value={form.municipal_code} onChange={(e) => set("municipal_code", e.target.value)} />
              )}
            </Field>
            <Field label="Alíquota do ISS (%)" optional error={errors.iss_rate} hint="De 0 a 5.">
              {(props) => (
                <input {...props} inputMode="decimal" maxLength={5} placeholder="2,00" className={fieldControlClass} value={form.iss_rate} onChange={(e) => set("iss_rate", e.target.value.replace(/[^\d,.]/g, ""))} />
              )}
            </Field>
            <Field label="Descrição padrão" optional error={errors.description} className="sm:col-span-2" hint="Sem diagnóstico nem detalhe clínico: a nota não é sigilosa.">
              {(props) => (
                <input {...props} maxLength={300} placeholder="Serviços de psicologia" className={fieldControlClass} value={form.description} onChange={(e) => set("description", e.target.value)} />
              )}
            </Field>
          </div>
        </SettingsCard>
      </fieldset>
      {canManage ? (
        <SaveBar
          dirty={dirty}
          saving={saving}
          onSave={() => void save()}
          onDiscard={() => {
            discard();
            setErrors({});
          }}
        />
      ) : null}
    </div>
  );
}
