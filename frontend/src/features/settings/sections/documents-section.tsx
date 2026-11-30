"use client";

import * as React from "react";
import { AlignCenter, AlignLeft, AlignRight, FileText, Plus, RotateCcw, Trash2, TriangleAlert, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ChipGroup, SwitchRow } from "@/components/ui/form-kit";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { useClinic, useClinicLogo } from "../clinic";
import { DocumentPaper } from "../components/document-paper";
import { ImagePicker } from "../components/image-picker";
import { Field, ReadOnlyNotice, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { ownLogoUrl, useDocumentBranding, useDocumentBrandingActions, type Branding } from "../document-branding";
import { isColor, lowContrast, unknownVariables, type BrandingConfig } from "../document-branding-rules";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";

const VARIABLE_LABELS: Record<string, string> = {
  clinica: "Nome da clínica",
  razao_social: "Razão social",
  cnpj: "CPF ou CNPJ",
  endereco: "Endereço",
  telefone: "Telefone",
  data: "Data de hoje",
  pagina: "Página",
  total_paginas: "Total de páginas",
};

type ColorKey = "header_color" | "header_band_color" | "header_divider_color" | "title_color" | "footer_color" | "footer_divider_color";

/** Combinações prontas: mudam só as cores. */
const PALETTES: Array<{ name: string; text: string; line: string; band: string; soft: string }> = [
  { name: "Padrão", text: "#1E1E3C", line: "#C8C8DC", band: "#EEF0F7", soft: "#646478" },
  { name: "Azul", text: "#1D4E89", line: "#A9C7E8", band: "#EAF2FB", soft: "#52667A" },
  { name: "Verde", text: "#22603F", line: "#B3D6C2", band: "#EAF5EF", soft: "#56685E" },
  { name: "Vinho", text: "#7A2340", line: "#E0B4C2", band: "#FAEEF2", soft: "#6E5860" },
  { name: "Terracota", text: "#A34A1C", line: "#E8C2AC", band: "#FBF0E9", soft: "#6F5F56" },
  { name: "Grafite", text: "#222222", line: "#CFCFCF", band: "#F3F3F3", soft: "#5C5C5C" },
];

export function DocumentsSection() {
  const query = useDocumentBranding();
  const clinic = useClinic();
  if (query.isLoading || clinic.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data) {
    return (
      <SectionError
        message={getPublicErrorMessage(query.error, "Não foi possível carregar a identidade dos documentos.")}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <Editor data={query.data} clinicLogoVersion={clinic.data?.logo_version ?? ""} />;
}

function Editor({ data, clinicLogoVersion }: { data: Branding; clinicLogoVersion: string }) {
  const { save, reset, uploadLogo, removeLogo, preview } = useDocumentBrandingActions();
  const clinicLogo = useClinicLogo();
  const confirm = useConfirm();
  const { form, update: set, dirty, discard } = useFormState(data.config);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  useReportDirty("documents", dirty);
  if (!form) return null;
  const editable = data.can_manage;

  const logo =
    form.logo_source === "own"
      ? data.has_own_logo
        ? ownLogoUrl(data.own_logo_version)
        : null
      : data.has_clinic_logo
        ? clinicLogo.url(clinicLogoVersion)
        : null;

  function validate(config: BrandingConfig): FieldErrors {
    const local: FieldErrors = {};
    const check = (name: string, text: string, allowed: string[]) => {
      const unknown = unknownVariables(text, allowed);
      if (unknown.length) local[name] = `Variável não disponível aqui: ${unknown.map((item) => `{${item}}`).join(", ")}`;
    };
    check("title", config.title, data.header_variables);
    check("header_lines", config.header_lines.join(" "), data.header_variables);
    check("footer_lines", config.footer_lines.join(" "), data.footer_variables);
    (Object.keys(config) as Array<keyof BrandingConfig>)
      .filter((name): name is ColorKey => name.endsWith("_color"))
      .forEach((name) => {
        if (!isColor(config[name])) local[name] = "Use uma cor como #1E1E3C.";
      });
    return local;
  }

  async function attempt(action: (config: BrandingConfig) => Promise<unknown>, fallback: string) {
    if (!form) return false;
    const local = validate(form);
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error("Revise os campos destacados.");
      return false;
    }
    try {
      await action(form);
      return true;
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, fallback));
      return false;
    }
  }

  async function submit() {
    if (await attempt((config) => save.mutateAsync(config), "Não foi possível salvar.")) {
      toast.success("Identidade salva. Vale para os próximos documentos.");
    }
  }

  async function openPdf() {
    // A aba abre no clique; depois de esperar o servidor, o navegador a bloquearia.
    const tab = window.open("", "_blank");
    const ok = await attempt(async (config) => {
      const url = URL.createObjectURL(await preview.mutateAsync(config));
      if (tab) tab.location.href = url;
      else window.location.href = url;
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }, "Não foi possível gerar o PDF de exemplo.");
    if (!ok) tab?.close();
  }

  async function restore() {
    const ok = await confirm({
      title: "Voltar ao layout padrão?",
      description: "Os próximos documentos saem sem esta identidade. Os já gerados não mudam.",
      confirmLabel: "Voltar ao padrão",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await reset.mutateAsync();
      discard();
      setErrors({});
      toast.success("Layout padrão restaurado.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível restaurar."));
    }
  }

  function applyPalette(palette: (typeof PALETTES)[number]) {
    set("header_color", palette.text);
    set("title_color", palette.text);
    set("header_divider_color", palette.line);
    set("footer_divider_color", palette.line);
    set("header_band_color", palette.band);
    set("footer_color", palette.soft);
  }

  const weak = lowContrast(form);
  const color = (name: ColorKey, label: string) => (
    <ColorField label={label} value={form[name]} error={errors[name]} onChange={(value) => set(name, value)} />
  );

  return (
    <div className="grid gap-5">
      {!editable ? <ReadOnlyNotice>Seu papel permite ver a identidade dos documentos, mas não alterar.</ReadOnlyNotice> : null}
      <p className="text-[13px] text-muted-foreground">
        {data.is_active
          ? "Vale para os documentos e recibos gerados a partir de agora. Os já gerados continuam como estão."
          : "Hoje a clínica usa o layout padrão. Ajuste ao seu gosto e salve para começar a usar."}
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        {/* No celular a folha vem antes: o efeito de cada ajuste fica à vista. */}
        <aside className="order-first grid gap-3 xl:order-last xl:sticky xl:top-20">
          <DocumentPaper config={form} variables={data.variables} logo={logo} />
          {weak.length ? (
            <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">
              <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              Pouco contraste no papel: {weak.join(", ")}.
            </p>
          ) : null}
          {editable ? (
            <Button variant="outline" isLoading={preview.isPending} leftIcon={<FileText className="size-4" />} onClick={() => void openPdf()}>
              Ver em PDF
            </Button>
          ) : null}
        </aside>

        <fieldset disabled={!editable} className="grid min-w-0 gap-5">
          <legend className="sr-only">Identidade dos documentos</legend>
          <SettingsCard title="Cores" description="Escolha uma combinação e ajuste o que quiser abaixo.">
            <div className="flex flex-wrap gap-2">
              {PALETTES.map((palette) => {
                const on = form.header_color === palette.text && form.title_color === palette.text && form.header_divider_color === palette.line;
                return (
                  <button
                    key={palette.name}
                    type="button"
                    aria-pressed={on}
                    onClick={() => applyPalette(palette)}
                    className={cn(
                      "flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-3 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on ? "border-primary bg-primary-soft" : "border-border hover:bg-secondary",
                    )}
                  >
                    <span className="flex size-6 overflow-hidden rounded-full ring-1 ring-black/10" aria-hidden="true">
                      <i className="w-1/2" style={{ background: palette.text }} />
                      <i className="w-1/2" style={{ background: palette.line }} />
                    </span>
                    {palette.name}
                  </button>
                );
              })}
            </div>
          </SettingsCard>

          <SettingsCard title="Logo">
            <div className="grid gap-4">
              <IconChoice
                label="Posição da logo"
                value={form.logo_position}
                onChange={(value) => set("logo_position", value)}
                options={[
                  { value: "left", label: "Esquerda", icon: AlignLeft },
                  { value: "center", label: "Centro", icon: AlignCenter },
                  { value: "right", label: "Direita", icon: AlignRight },
                  { value: "none", label: "Sem logo" },
                ]}
              />
              {form.logo_position !== "none" ? (
                <>
                  <ChipGroup
                    label="Qual logo usar"
                    value={form.logo_source}
                    onChange={(value) => set("logo_source", value)}
                    options={[
                      { value: "clinic", label: "A logo da clínica" },
                      { value: "own", label: "Outra, só nos documentos" },
                    ]}
                  />
                  {form.logo_source === "clinic" && !data.has_clinic_logo ? (
                    <p className="text-[13px] text-warning">A clínica ainda não tem logo. Envie em Clínica, Dados da clínica.</p>
                  ) : null}
                  {form.logo_source === "own" ? (
                    <ImagePicker
                      src={data.has_own_logo ? ownLogoUrl(data.own_logo_version) : null}
                      alt="Logo dos documentos"
                      fallback={<FileText className="size-6" />}
                      shape="rounded"
                      title="Logo dos documentos"
                      hint="JPG, PNG ou WebP de até 2 MB."
                      uploading={uploadLogo.isPending}
                      removing={removeLogo.isPending}
                      onUpload={(file) => uploadLogo.mutateAsync(file)}
                      onRemove={() => removeLogo.mutateAsync()}
                      removeTitle="Remover a logo dos documentos?"
                    />
                  ) : null}
                  <label className="grid gap-2 text-[13px] font-medium">
                    Altura: {form.logo_height} mm
                    <input
                      type="range"
                      min={10}
                      max={40}
                      value={form.logo_height}
                      onChange={(event) => set("logo_height", Number(event.target.value))}
                      className="w-full accent-primary"
                    />
                  </label>
                </>
              ) : null}
            </div>
          </SettingsCard>

          <SettingsCard title="Cabeçalho" description="Aparece no topo de todas as páginas.">
            <div className="grid gap-4">
              <Field label="Título" optional error={errors.title} hint="Em branco, usa o nome da clínica.">
                {(props) => (
                  <input
                    {...props}
                    maxLength={120}
                    placeholder={data.variables.clinica}
                    className={fieldControlClass}
                    value={form.title}
                    onChange={(event) => set("title", event.target.value)}
                  />
                )}
              </Field>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <SwitchRow
                  title="Endereço"
                  description={data.variables.endereco || "Ainda não preenchido em Clínica"}
                  checked={form.show_address}
                  onChange={(value) => set("show_address", value)}
                />
                <SwitchRow
                  title="Telefone"
                  description={data.variables.telefone || "Ainda não preenchido em Clínica"}
                  checked={form.show_phone}
                  onChange={(value) => set("show_phone", value)}
                />
              </div>
              <LinesEditor
                label="Linhas extras"
                max={4}
                lines={form.header_lines}
                variables={data.header_variables}
                error={errors.header_lines}
                onChange={(value) => set("header_lines", value)}
              />
              <div className="grid items-start gap-4 sm:grid-cols-2">
                {color("header_color", "Cor do texto")}
                <Toggleable label="Linha divisória" on={form.header_divider} onToggle={(value) => set("header_divider", value)}>
                  {color("header_divider_color", "Cor da linha")}
                </Toggleable>
                <Toggleable label="Faixa de fundo" on={form.header_band} onToggle={(value) => set("header_band", value)}>
                  {color("header_band_color", "Cor da faixa")}
                </Toggleable>
              </div>
            </div>
          </SettingsCard>

          <SettingsCard title="Texto do documento">
            <div className="grid gap-4 sm:grid-cols-2">
              {color("title_color", "Cor dos títulos")}
              <div className="grid content-start gap-1.5">
                <span className="text-[13px] font-medium">Fonte</span>
                <ChipGroup
                  label="Fonte"
                  value={form.font}
                  onChange={(value) => set("font", value)}
                  options={[
                    { value: "sans", label: "Sem serifa" },
                    { value: "serif", label: "Com serifa" },
                  ]}
                />
              </div>
            </div>
          </SettingsCard>

          <SettingsCard title="Rodapé" description="Aparece no pé de todas as páginas, com o número do documento.">
            <div className="grid gap-4">
              <LinesEditor
                label="Linhas"
                max={3}
                lines={form.footer_lines}
                variables={data.footer_variables}
                error={errors.footer_lines}
                onChange={(value) => set("footer_lines", value)}
              />
              <SwitchRow
                title="Numerar páginas"
                description="Página 1 de 2"
                checked={form.page_numbers}
                onChange={(value) => set("page_numbers", value)}
              />
              <IconChoice
                label="Alinhamento do rodapé"
                value={form.footer_align}
                onChange={(value) => set("footer_align", value)}
                options={[
                  { value: "left", label: "Esquerda", icon: AlignLeft },
                  { value: "center", label: "Centro", icon: AlignCenter },
                  { value: "right", label: "Direita", icon: AlignRight },
                ]}
              />
              <div className="grid items-start gap-4 sm:grid-cols-2">
                {color("footer_color", "Cor do texto")}
                <Toggleable label="Linha divisória" on={form.footer_divider} onToggle={(value) => set("footer_divider", value)}>
                  {color("footer_divider_color", "Cor da linha")}
                </Toggleable>
              </div>
            </div>
          </SettingsCard>

          {editable && data.is_active ? (
            <Button type="button" variant="ghost" className="justify-self-start" isLoading={reset.isPending} leftIcon={<RotateCcw className="size-4" />} onClick={() => void restore()}>
              Voltar ao layout padrão
            </Button>
          ) : null}
        </fieldset>
      </div>
      {editable && !dirty && !data.is_active ? (
        <Button className="justify-self-start" isLoading={save.isPending} onClick={() => void submit()}>
          Usar esta identidade
        </Button>
      ) : editable ? (
        <SaveBar
          dirty={dirty}
          saving={save.isPending}
          onSave={() => void submit()}
          onDiscard={() => {
            discard();
            setErrors({});
          }}
        />
      ) : null}
    </div>
  );
}

function IconChoice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; icon?: LucideIcon }>;
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-[13px] font-medium">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map(({ value: option, label: text, icon: Icon }) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={value === option}
            onClick={() => onChange(option)}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 text-[13px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value === option ? "border-primary bg-primary-soft font-medium text-primary" : "border-border hover:bg-secondary",
            )}
          >
            {Icon ? <Icon className="size-4" aria-hidden="true" /> : null}
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggleable({ label, on, onToggle, children }: { label: string; on: boolean; onToggle: (value: boolean) => void; children: React.ReactNode }) {
  return (
    <div className="grid gap-3">
      <SwitchRow title={label} checked={on} onChange={onToggle} />
      {on ? children : null}
    </div>
  );
}

function ColorField({ label, value, error, onChange }: { label: string; value: string; error?: string; onChange: (value: string) => void }) {
  return (
    <Field label={label} error={error}>
      {(props) => (
        <span className="flex gap-2">
          <input
            type="color"
            aria-label={`${label}: escolher`}
            value={isColor(value) ? value : "#000000"}
            onChange={(event) => onChange(event.target.value.toUpperCase())}
            className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-border bg-transparent"
          />
          <input
            {...props}
            maxLength={7}
            className={cn(fieldControlClass, "font-mono")}
            value={value}
            onChange={(event) => onChange(event.target.value.toUpperCase())}
          />
        </span>
      )}
    </Field>
  );
}

function LinesEditor({
  label,
  max,
  lines,
  variables,
  error,
  onChange,
}: {
  label: string;
  max: number;
  lines: string[];
  variables: string[];
  error?: string;
  onChange: (value: string[]) => void;
}) {
  const [focused, setFocused] = React.useState(0);
  const inputs = React.useRef<Array<HTMLInputElement | null>>([]);
  const replace = (index: number, value: string) => onChange(lines.map((line, position) => (position === index ? value : line)));

  function insert(name: string) {
    const token = `{${name}}`;
    if (!lines.length) {
      onChange([token]);
      return;
    }
    const index = Math.min(focused, lines.length - 1);
    const input = inputs.current[index];
    const at = input?.selectionStart ?? lines[index].length;
    const next = lines[index].slice(0, at) + token + lines[index].slice(input?.selectionEnd ?? at);
    if (next.length > 160) return;
    replace(index, next);
    window.setTimeout(() => {
      input?.focus();
      input?.setSelectionRange(at + token.length, at + token.length);
    }, 0);
  }

  return (
    <div className="grid gap-2">
      <span className="text-[13px] font-medium">{label}</span>
      {lines.map((line, index) => (
        <span key={index} className="flex gap-2">
          <input
            ref={(element) => {
              inputs.current[index] = element;
            }}
            aria-label={`${label}: linha ${index + 1}`}
            aria-invalid={error ? true : undefined}
            maxLength={160}
            className={fieldControlClass}
            value={line}
            onFocus={() => setFocused(index)}
            onChange={(event) => replace(index, event.target.value)}
          />
          <button
            type="button"
            aria-label={`Remover linha ${index + 1}`}
            onClick={() => onChange(lines.filter((_, position) => position !== index))}
            className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-danger-soft hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Trash2 className="size-4" />
          </button>
        </span>
      ))}
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {lines.length < max ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={<Plus className="size-4" />}
            onClick={() => {
              setFocused(lines.length);
              onChange([...lines, ""]);
            }}
          >
            Adicionar linha
          </Button>
        ) : null}
        {lines.length
          ? variables.map((name) => (
              <button
                key={name}
                type="button"
                // Mantém o foco na linha: a variável entra onde está o cursor.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(name)}
                className="rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                + {VARIABLE_LABELS[name] ?? name}
              </button>
            ))
          : null}
      </div>
    </div>
  );
}
