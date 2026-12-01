"use client";

import * as React from "react";
import { BadgeCheck, Building2, ChevronDown, Clock, Landmark, ReceiptText, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass } from "@/lib/form-styles";
import { isValidCep, isValidCpfOrCnpj, isValidEmail, isValidPhone, maskCep, maskCpfCnpj, maskPhone, onlyDigits } from "@/lib/masks";
import { cn } from "@/lib/utils";

import {
  useClinic,
  useClinicBank,
  useClinicLogo,
  useClinicProfessional,
  useUpdateClinic,
  useUpdateClinicBank,
  useUpdateClinicProfessional,
  type Clinic,
  type ClinicProfessional,
  type OpeningHour,
  type TaxRegime,
} from "../clinic";
import { BankFields, validateBank } from "../components/bank-fields";
import { ImagePicker } from "../components/image-picker";
import { Field, ReadOnlyNotice, SaveBar, SectionError, SectionSkeleton, useFormState } from "../components/settings-ui";
import { useReportDirty, useUnsavedChanges } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import type { AddressValue, PaymentDetails } from "../types";
import { STATES } from "./brazil";

const WEEKDAYS = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];

const TAX_REGIMES: Array<[TaxRegime, string]> = [
  ["", "Selecione"],
  ["individual", "Pessoa física (autônomo)"],
  ["mei", "MEI"],
  ["simples", "Simples Nacional"],
  ["presumed", "Lucro presumido"],
  ["real", "Lucro real"],
];

type BlockId = "dados" | "fiscal" | "horarios" | "banco" | "profissional";

export function ClinicSection() {
  const clinic = useClinic();
  const [open, setOpen] = React.useState<BlockId | null>(null);
  const { confirmLeave } = useUnsavedChanges();

  if (clinic.isLoading) return <SectionSkeleton />;
  if (clinic.isError || !clinic.data) {
    return <SectionError message="Não foi possível carregar os dados da clínica." onRetry={() => void clinic.refetch()} />;
  }
  const data = clinic.data;

  async function toggle(id: BlockId) {
    if (open && !(await confirmLeave())) return;
    setOpen(open === id ? null : id);
  }

  const blocks: Array<{ id: BlockId; icon: LucideIcon; title: string; summary: string; done: boolean; body: React.ReactNode }> = [
    {
      id: "dados",
      icon: Building2,
      title: "Dados da clínica",
      summary: [data.name, data.phone && maskPhone(data.phone), [data.address.city, data.address.state].filter(Boolean).join(" - ")]
        .filter(Boolean)
        .join(" · "),
      done: Boolean(data.name && data.phone && data.address.city),
      body: <IdentityBlock clinic={data} />,
    },
    {
      id: "fiscal",
      icon: ReceiptText,
      title: "Dados fiscais",
      summary: [data.document, TAX_REGIMES.find(([value]) => value && value === data.tax_regime)?.[1]].filter(Boolean).join(" · "),
      done: Boolean(data.document && data.tax_regime),
      body: <FiscalBlock clinic={data} />,
    },
    {
      id: "horarios",
      icon: Clock,
      title: "Horários de funcionamento",
      summary: data.opening_hours.length
        ? `${data.opening_hours.length} ${data.opening_hours.length === 1 ? "dia" : "dias"} por semana`
        : "",
      done: data.opening_hours.length > 0,
      body: <HoursBlock clinic={data} />,
    },
  ];
  if (data.can_manage_bank) {
    blocks.push({
      id: "banco",
      icon: Landmark,
      title: "Dados bancários",
      summary: data.has_bank ? "Preenchidos e criptografados" : "",
      done: data.has_bank,
      body: <BankBlock />,
    });
  }
  if (data.can_practice) {
    blocks.push({
      id: "profissional",
      icon: BadgeCheck,
      title: "Seu registro profissional",
      summary: "Conselho, número, UF e CPF",
      done: false,
      body: <ProfessionalBlock />,
    });
  }

  return (
    <div className="grid gap-3">
      {!data.can_manage ? (
        <ReadOnlyNotice>Seu papel permite ver os dados da clínica. Para alterar, peça ao proprietário ou administrador.</ReadOnlyNotice>
      ) : null}
      {blocks.map((block) => {
        const Icon = block.icon;
        const expanded = open === block.id;
        return (
          <section key={block.id} className={cn("rounded-2xl border bg-card transition", expanded ? "border-primary/40" : "border-border")}>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={`clinic-${block.id}`}
              onClick={() => void toggle(block.id)}
              className="flex w-full items-center gap-3.5 rounded-2xl p-4 text-left outline-none transition hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring sm:px-5"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
                <Icon className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">{block.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{block.summary || "Ainda não preenchido"}</span>
              </span>
              {block.done ? (
                <span className="hidden rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success sm:inline">Completo</span>
              ) : null}
              <ChevronDown
                className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", expanded && "rotate-180")}
                aria-hidden="true"
              />
            </button>
            {expanded ? (
              <div id={`clinic-${block.id}`} className="border-t border-border p-4 sm:p-5">
                {block.body}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

/** Salva um bloco da clínica: validação local, erros por campo e aviso. */
function useBlockSave(onSaved: string) {
  const update = useUpdateClinic();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  async function save(payload: Partial<Clinic>, local: FieldErrors = {}) {
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error("Revise os campos destacados.");
      return;
    }
    try {
      await update.mutateAsync(payload);
      toast.success(onSaved);
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }
  return { save, saving: update.isPending, errors, clearErrors: () => setErrors({}) };
}

const EMPTY_ADDRESS: Required<AddressValue> = {
  zip_code: "",
  street: "",
  number: "",
  complement: "",
  district: "",
  city: "",
  state: "",
};

function IdentityBlock({ clinic }: { clinic: Clinic }) {
  const logo = useClinicLogo();
  const source = React.useMemo(
    () => ({
      name: clinic.name,
      email: clinic.email,
      phone: clinic.phone ? maskPhone(clinic.phone) : "",
      address: { ...EMPTY_ADDRESS, ...clinic.address },
    }),
    [clinic],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  const { save, saving, errors, clearErrors } = useBlockSave("Dados da clínica salvos.");
  useReportDirty("clinic-identity", dirty);
  if (!form) return null;
  const setAddress = (key: keyof AddressValue, value: string) => set("address", { ...form.address, [key]: value });

  function submit() {
    if (!form) return;
    const local: FieldErrors = {};
    if (!form.name.trim()) local.name = "Informe o nome da clínica.";
    if (form.email && !isValidEmail(form.email)) local.email = "E-mail inválido.";
    if (form.phone && !isValidPhone(form.phone)) local.phone = "Use DDD e número, por exemplo (11) 3456-7890.";
    if (form.address.zip_code && !isValidCep(form.address.zip_code)) local.zip_code = "CEP deve ter 8 dígitos.";
    void save({ ...form, name: form.name.trim(), email: form.email.trim() }, local);
  }

  const addressInput = (key: keyof AddressValue, label: string, span: string, placeholder?: string) => (
    <Field label={label} optional className={span}>
      {(props) => (
        <input
          {...props}
          maxLength={120}
          placeholder={placeholder}
          className={fieldControlClass}
          value={form.address[key]}
          onChange={(event) => setAddress(key, event.target.value)}
        />
      )}
    </Field>
  );

  return (
    <fieldset disabled={!clinic.can_manage} className="grid gap-5">
      <ImagePicker
        shape="rounded"
        src={clinic.has_logo ? logo.url(clinic.logo_version) : null}
        alt="Logo da clínica"
        fallback={<Building2 className="size-7 text-muted-foreground" aria-hidden="true" />}
        title="Logo"
        hint="JPG, PNG ou WebP, até 2 MB. PNG com fundo transparente fica melhor."
        uploading={logo.upload.isPending}
        removing={logo.remove.isPending}
        onUpload={(file) => logo.upload.mutateAsync(file)}
        onRemove={() => logo.remove.mutateAsync()}
        removeTitle="Remover a logo da clínica?"
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome da clínica" required error={errors.name} className="sm:col-span-2">
          {(props) => <input {...props} maxLength={160} className={fieldControlClass} value={form.name} onChange={(e) => set("name", e.target.value)} />}
        </Field>
        <Field label="E-mail" optional error={errors.email}>
          {(props) => <input {...props} type="email" className={fieldControlClass} value={form.email} onChange={(e) => set("email", e.target.value)} />}
        </Field>
        <Field label="Telefone" optional error={errors.phone}>
          {(props) => (
            <input {...props} type="tel" inputMode="tel" placeholder="(11) 3456-7890" className={fieldControlClass} value={form.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} />
          )}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-6">
        <Field label="CEP" optional className="sm:col-span-2" error={errors.zip_code ?? errors.address}>
          {(props) => (
            <input {...props} inputMode="numeric" placeholder="00000-000" className={fieldControlClass} value={form.address.zip_code} onChange={(e) => setAddress("zip_code", maskCep(e.target.value))} />
          )}
        </Field>
        {addressInput("street", "Rua", "sm:col-span-4")}
        {addressInput("number", "Número", "sm:col-span-2")}
        {addressInput("complement", "Complemento", "sm:col-span-4", "Sala 12")}
        {addressInput("district", "Bairro", "sm:col-span-2")}
        {addressInput("city", "Cidade", "sm:col-span-2")}
        <Field label="UF" optional className="sm:col-span-2" hint="Também define o fuso horário.">
          {(props) => (
            <select {...props} className={fieldSelectClass} value={form.address.state} onChange={(e) => setAddress("state", e.target.value)}>
              <option value="">—</option>
              {STATES.map((state) => (
                <option key={state}>{state}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={submit} onDiscard={() => { discard(); clearErrors(); }} />
    </fieldset>
  );
}

function FiscalBlock({ clinic }: { clinic: Clinic }) {
  const source = React.useMemo(
    () => ({
      legal_name: clinic.legal_name,
      document: clinic.document ? maskCpfCnpj(clinic.document) : "",
      tax_regime: clinic.tax_regime,
      cnae: clinic.cnae,
      municipal_registration: clinic.municipal_registration,
      state_registration: clinic.state_registration,
      ibge_city_code: clinic.ibge_city_code,
    }),
    [clinic],
  );
  const { form, update: set, dirty, discard } = useFormState(source);
  const { save, saving, errors, clearErrors } = useBlockSave("Dados fiscais salvos.");
  useReportDirty("clinic-fiscal", dirty);
  if (!form) return null;

  function submit() {
    if (!form) return;
    const local: FieldErrors = {};
    if (form.document && !isValidCpfOrCnpj(form.document)) local.document = "CPF ou CNPJ inválido.";
    if (form.cnae && form.cnae.length !== 7) local.cnae = "O CNAE tem 7 dígitos.";
    if (form.ibge_city_code && form.ibge_city_code.length !== 7) local.ibge_city_code = "O código tem 7 dígitos.";
    void save(form, local);
  }

  return (
    <fieldset disabled={!clinic.can_manage} className="grid gap-4 sm:grid-cols-2">
      <Field label="CPF ou CNPJ da clínica" optional error={errors.document}>
        {(props) => (
          <input {...props} inputMode="numeric" placeholder="00.000.000/0000-00" className={fieldControlClass} value={form.document} onChange={(e) => set("document", maskCpfCnpj(e.target.value))} />
        )}
      </Field>
      <Field label="Razão social" optional error={errors.legal_name}>
        {(props) => <input {...props} maxLength={200} className={fieldControlClass} value={form.legal_name} onChange={(e) => set("legal_name", e.target.value)} />}
      </Field>
      <Field label="Regime tributário" optional hint="Na dúvida, confirme com o contador." error={errors.tax_regime}>
        {(props) => (
          <select {...props} className={fieldSelectClass} value={form.tax_regime} onChange={(e) => set("tax_regime", e.target.value as TaxRegime)}>
            {TAX_REGIMES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="CNAE" optional error={errors.cnae}>
        {(props) => (
          <input {...props} inputMode="numeric" placeholder="8650003" className={fieldControlClass} value={form.cnae} onChange={(e) => set("cnae", onlyDigits(e.target.value).slice(0, 7))} />
        )}
      </Field>
      <Field label="Inscrição municipal" optional>
        {(props) => <input {...props} maxLength={30} className={fieldControlClass} value={form.municipal_registration} onChange={(e) => set("municipal_registration", e.target.value)} />}
      </Field>
      <Field label="Inscrição estadual" optional>
        {(props) => <input {...props} maxLength={30} className={fieldControlClass} value={form.state_registration} onChange={(e) => set("state_registration", e.target.value)} />}
      </Field>
      <Field label="Código IBGE do município" optional hint="7 dígitos." error={errors.ibge_city_code}>
        {(props) => (
          <input {...props} inputMode="numeric" placeholder="3550308" className={fieldControlClass} value={form.ibge_city_code} onChange={(e) => set("ibge_city_code", onlyDigits(e.target.value).slice(0, 7))} />
        )}
      </Field>
      <div className="sm:col-span-2">
        <SaveBar dirty={dirty} saving={saving} onSave={submit} onDiscard={() => { discard(); clearErrors(); }} />
      </div>
    </fieldset>
  );
}

function HoursBlock({ clinic }: { clinic: Clinic }) {
  const source = React.useMemo(() => ({ hours: clinic.opening_hours }), [clinic.opening_hours]);
  const { form, update: set, dirty, discard } = useFormState(source);
  const { save, saving, clearErrors } = useBlockSave("Horários de funcionamento salvos.");
  useReportDirty("clinic-hours", dirty);
  if (!form) return null;
  const hours = form.hours;
  const ordered = (items: OpeningHour[]) => [...items].sort((a, b) => a.weekday - b.weekday);
  const change = (weekday: number, patch: Partial<OpeningHour>) =>
    set("hours", hours.map((item) => (item.weekday === weekday ? { ...item, ...patch } : item)));
  const toggle = (weekday: number) => {
    const last = hours.at(-1);
    set(
      "hours",
      hours.some((item) => item.weekday === weekday)
        ? hours.filter((item) => item.weekday !== weekday)
        : ordered([...hours, { weekday, start: last?.start ?? "08:00", end: last?.end ?? "18:00" }]),
    );
  };
  const invalid = hours.filter((item) => !item.start || !item.end || item.end <= item.start).map((item) => item.weekday);

  return (
    <fieldset disabled={!clinic.can_manage} className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Vale para quem ainda não definiu o próprio expediente na Agenda. Clique nos dias em que a clínica abre.
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Dias de funcionamento">
        {WEEKDAYS.map((label, weekday) => {
          const on = hours.some((item) => item.weekday === weekday);
          return (
            <button
              key={label}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(weekday)}
              className={cn(
                "rounded-full border px-4 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
      <ul className="grid gap-2">
        {hours.map((item) => (
          <li key={item.weekday} className="flex flex-wrap items-center gap-2.5">
            <span className="w-20 text-sm">{WEEKDAYS[item.weekday]}</span>
            <input type="time" aria-label={`Abertura, ${WEEKDAYS[item.weekday]}`} className={cn(fieldControlClass, "w-32")} value={item.start} onChange={(e) => change(item.weekday, { start: e.target.value })} />
            <span className="text-sm text-muted-foreground">até</span>
            <input
              type="time"
              aria-label={`Fechamento, ${WEEKDAYS[item.weekday]}`}
              aria-invalid={invalid.includes(item.weekday) || undefined}
              className={cn(fieldControlClass, "w-32")}
              value={item.end}
              onChange={(e) => change(item.weekday, { end: e.target.value })}
            />
            {invalid.includes(item.weekday) ? <span role="alert" className="text-xs text-danger">O fim deve ser depois do início.</span> : null}
          </li>
        ))}
      </ul>
      <SaveBar dirty={dirty} saving={saving} disabled={invalid.length > 0} onSave={() => void save({ opening_hours: hours })} onDiscard={() => { discard(); clearErrors(); }} />
    </fieldset>
  );
}

function BankBlock() {
  const query = useClinicBank(true);
  const update = useUpdateClinicBank();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const { form, update: set, dirty, discard } = useFormState<PaymentDetails>(query.data);
  useReportDirty("clinic-bank", dirty);
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !form) return <SectionError message="Não foi possível carregar os dados bancários." onRetry={() => void query.refetch()} />;

  async function save() {
    if (!form) return;
    const local = validateBank(form);
    setErrors(local);
    if (Object.keys(local).length) return void toast.error("Revise os campos destacados.");
    try {
      await update.mutateAsync(form);
      toast.success("Dados bancários salvos.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar os dados bancários."));
    }
  }

  return (
    <>
      <BankFields form={form} set={set} errors={errors} />
      <SaveBar dirty={dirty} saving={update.isPending} onSave={() => void save()} onDiscard={() => { discard(); setErrors({}); }} />
    </>
  );
}

const COUNCILS = ["CRP", "CRM", "CRFa", "CREFITO", "CRESS", "CRN", "COREN", "Outro"];

function ProfessionalBlock() {
  const query = useClinicProfessional(true);
  const update = useUpdateClinicProfessional();
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const { form, update: set, dirty, discard } = useFormState<ClinicProfessional>(query.data);
  useReportDirty("clinic-professional", dirty);
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !form) return <SectionError message="Não foi possível carregar seu registro." onRetry={() => void query.refetch()} />;

  async function save() {
    if (!form) return;
    const local: FieldErrors = {};
    if (form.cpf && (onlyDigits(form.cpf).length !== 11 || !isValidCpfOrCnpj(form.cpf))) local.cpf = "CPF inválido.";
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      await update.mutateAsync(form);
      toast.success("Registro profissional salvo.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar o registro."));
    }
  }

  return (
    <div className="grid gap-4 sm:grid-cols-4">
      <Field label="Conselho" error={errors.council_type}>
        {(props) => (
          <select {...props} className={fieldSelectClass} value={form.council_type} onChange={(e) => set("council_type", e.target.value)}>
            <option value="">—</option>
            {[...new Set([...COUNCILS, form.council_type])].filter(Boolean).map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Número do registro" optional error={errors.crp_number} className="sm:col-span-2">
        {(props) => <input {...props} maxLength={24} placeholder="06/123456" className={fieldControlClass} value={form.crp_number} onChange={(e) => set("crp_number", e.target.value)} />}
      </Field>
      <Field label="UF" optional error={errors.council_region}>
        {(props) => (
          <select {...props} className={fieldSelectClass} value={form.council_region} onChange={(e) => set("council_region", e.target.value)}>
            <option value="">—</option>
            {STATES.map((state) => (
              <option key={state}>{state}</option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Seu CPF" optional error={errors.cpf} hint="Sai nos recibos e no arquivo do Carnê-Leão. Não é o documento da clínica." className="sm:col-span-2">
        {(props) => (
          <input {...props} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" className={fieldControlClass} value={form.cpf} onChange={(e) => set("cpf", maskCpfCnpj(onlyDigits(e.target.value).slice(0, 11)))} />
        )}
      </Field>
      <div className="sm:col-span-4">
        <SaveBar dirty={dirty} saving={update.isPending} onSave={() => void save()} onDiscard={() => { discard(); setErrors({}); }} />
      </div>
    </div>
  );
}
