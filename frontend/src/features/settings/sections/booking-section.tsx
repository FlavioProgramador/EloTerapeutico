"use client";

import * as React from "react";
import { Copy, ExternalLink, Image as ImageIcon, Plus, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ChipGroup, SwitchRow } from "@/components/ui/form-kit";
import { brandStyle } from "@/features/agenda/public/booking-brand";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { bookingImageUrl, useBookingPage, useBookingPageActions, type BookingPage, type BookingPageSettings } from "../booking-page";
import { useClinic, useClinicLogo } from "../clinic";
import { BookingQrCode } from "../components/booking-qr";
import { ImagePicker } from "../components/image-picker";
import { Field, ReadOnlyNotice, SaveBar, SectionError, SectionSkeleton, SettingsCard, useFormState } from "../components/settings-ui";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";

const FORM_KEYS = ["slug", "min_notice_hours", "max_days_ahead", "primary_color", "secondary_color", "welcome", "description", "policy", "faq"] as const;
type BookingForm = Pick<BookingPageSettings, (typeof FORM_KEYS)[number]>;

const pick = (page: BookingPage): BookingForm => ({
  slug: page.slug,
  min_notice_hours: page.min_notice_hours,
  max_days_ahead: page.max_days_ahead,
  primary_color: page.primary_color,
  secondary_color: page.secondary_color,
  welcome: page.welcome,
  description: page.description,
  policy: page.policy,
  faq: page.faq,
});

export function BookingSection() {
  const query = useBookingPage();
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data) {
    return (
      <SectionError
        message={getPublicErrorMessage(query.error, "Não foi possível carregar o agendamento online.")}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <Content page={query.data} />;
}

function Content({ page }: { page: BookingPage }) {
  const { save, list, upload, remove } = useBookingPageActions();
  const clinic = useClinic();
  const clinicLogo = useClinicLogo();
  const source = React.useMemo(() => pick(page), [page]);
  const { form, update: set, dirty, discard } = useFormState(source);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  useReportDirty("booking-page", dirty);
  if (!form) return null;
  const editable = page.can_manage;
  const url = typeof window === "undefined" ? page.public_path : `${window.location.origin}${page.public_path}`;

  async function toggle(payload: Partial<BookingPageSettings>, success: string) {
    try {
      await save.mutateAsync(payload);
      toast.success(success);
    } catch (error) {
      toast.error(Object.values(fieldErrorsFrom(error))[0] ?? getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  async function submit() {
    if (!form) return;
    const local: FieldErrors = {};
    if (form.slug && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(form.slug)) local.slug = "Use só letras minúsculas, números e hífen.";
    else if (form.slug && form.slug.length < 3) local.slug = "Use ao menos 3 caracteres.";
    for (const name of ["primary_color", "secondary_color"] as const) {
      if (form[name] && !/^#[0-9A-Fa-f]{6}$/.test(form[name])) local[name] = "Use uma cor como #7C6FF0.";
    }
    setErrors(local);
    if (Object.keys(local).length) {
      toast.error("Revise os campos destacados.");
      return;
    }
    try {
      await save.mutateAsync(form);
      toast.success("Página de agendamento salva.");
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  const logo = page.has_logo
    ? bookingImageUrl("logo", page.image_version)
    : page.has_clinic_logo
      ? clinicLogo.url(clinic.data?.logo_version ?? "")
      : null;
  const banner = page.has_banner ? bookingImageUrl("banner", page.image_version) : null;
  const openCount = page.professionals.filter((item) => item.is_open && item.is_listed).length;

  const number = (name: "min_notice_hours" | "max_days_ahead", label: string, hint: string, min: number, max: number) => (
    <Field label={label} optional error={errors[name]} hint={hint}>
      {(props) => (
        <input
          {...props}
          type="number"
          min={min}
          max={max}
          placeholder="Cada profissional decide"
          className={fieldControlClass}
          value={form[name] ?? ""}
          onChange={(event) => set(name, event.target.value === "" ? null : Math.trunc(Number(event.target.value)))}
        />
      )}
    </Field>
  );

  const color = (name: "primary_color" | "secondary_color", label: string, hint: string) => (
    <Field label={label} optional error={errors[name]} hint={hint}>
      {(props) => (
        <span className="flex gap-2">
          <input
            type="color"
            aria-label={`${label}: escolher`}
            value={/^#[0-9A-Fa-f]{6}$/.test(form[name]) ? form[name] : "#7C6FF0"}
            onChange={(event) => set(name, event.target.value.toUpperCase())}
            className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-border bg-transparent"
          />
          <input
            {...props}
            maxLength={7}
            placeholder="Cor padrão"
            className={cn(fieldControlClass, "font-mono")}
            value={form[name]}
            onChange={(event) => set(name, event.target.value.toUpperCase())}
          />
        </span>
      )}
    </Field>
  );

  const text = (name: "welcome" | "description" | "policy", label: string, max: number, rows: number, placeholder: string, hint?: string) => (
    <Field label={label} optional error={errors[name]} hint={hint}>
      {(props) => (
        <textarea
          {...props}
          rows={rows}
          maxLength={max}
          placeholder={placeholder}
          className={fieldTextareaClass}
          value={form[name]}
          onChange={(event) => set(name, event.target.value)}
        />
      )}
    </Field>
  );

  return (
    <div className="space-y-5">
      {!editable ? <ReadOnlyNotice>Seu papel permite ver a página de agendamento, mas não alterar.</ReadOnlyNotice> : null}
      <fieldset disabled={!editable} className="space-y-5">
        <legend className="sr-only">Agendamento online</legend>
        <SettingsCard title="Página pública">
          <div className="grid gap-4">
            <SwitchRow
              title="Receber agendamentos pela página"
              description={
                !page.is_enabled
                  ? "Desligada: ninguém consegue pedir horário."
                  : openCount
                    ? `${openCount} ${openCount === 1 ? "profissional com agenda aberta" : "profissionais com agenda aberta"}.`
                    : "Ligada, mas ninguém abriu a agenda ainda."
              }
              checked={page.is_enabled}
              onChange={(value) => void toggle({ is_enabled: value }, value ? "Página ligada." : "Página desligada.")}
            />
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-secondary px-3 py-2 text-xs">{url}</code>
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<Copy className="size-4" />}
                onClick={() =>
                  navigator.clipboard
                    .writeText(url)
                    .then(() => toast.success("Link copiado."))
                    .catch(() => toast.error("Não foi possível copiar."))
                }
              >
                Copiar
              </Button>
              <a
                href={page.public_path}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-primary hover:bg-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ExternalLink className="size-4" aria-hidden="true" /> Abrir
              </a>
            </div>
            <BookingQrCode url={url} name={page.slug || page.default_slug} />
            <Field
              label="Endereço próprio"
              optional
              error={errors.slug}
              hint={`O endereço original (${page.default_slug}) continua funcionando.`}
            >
              {(props) => (
                <span className="flex items-center gap-2">
                  <span className="text-[13px] text-muted-foreground">/agendar/</span>
                  <input
                    {...props}
                    maxLength={60}
                    placeholder={page.default_slug}
                    className={fieldControlClass}
                    value={form.slug}
                    onChange={(event) => set("slug", event.target.value.toLowerCase().replace(/\s+/g, "-"))}
                  />
                </span>
              )}
            </Field>
          </div>
        </SettingsCard>

        <SettingsCard title="Como os pedidos entram">
          <div className="grid gap-4">
            <ChipGroup
              label="Aprovação dos pedidos"
              value={page.confirmation}
              onChange={(value) => void toggle({ confirmation: value }, "Aprovação atualizada.")}
              options={[
                { value: "professional", label: "Cada profissional decide" },
                { value: "manual", label: "Sempre revisar" },
                { value: "automatic", label: "Aceitar sozinho" },
              ]}
            />
            <div className="grid gap-2.5 sm:grid-cols-2">
              <SwitchRow
                title="Exigir CPF"
                description="Guardado com criptografia."
                checked={page.require_cpf}
                onChange={(value) => void toggle({ require_cpf: value }, value ? "CPF obrigatório." : "CPF dispensado.")}
              />
              <SwitchRow
                title="Verificar o telefone por WhatsApp"
                description={page.otp_ready ? "A pessoa digita um código de 6 números." : "Precisa do número conectado e do modelo de código."}
                checked={page.require_verification}
                onChange={(value) => void toggle({ require_verification: value }, value ? "Verificação ligada." : "Verificação desligada.")}
              />
            </div>
            {page.require_verification && !page.otp_ready ? (
              <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
                A verificação está ligada, mas o WhatsApp não está pronto. A página não aceita pedidos até você reconectar ou
                desligar a verificação.
              </p>
            ) : null}
            {!page.otp_ready ? (
              <Link href="/dashboard/configuracoes?tab=whatsapp" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                <ShieldCheck className="size-4" aria-hidden="true" /> Preparar a verificação em WhatsApp
              </Link>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              {number("min_notice_hours", "Antecedência mínima (horas)", "Vale a maior entre a da clínica e a do profissional.", 0, 720)}
              {number("max_days_ahead", "Até quantos dias à frente", "Vale o menor entre o da clínica e o do profissional.", 1, 180)}
            </div>
          </div>
        </SettingsCard>

        <SettingsCard title="O que a página mostra">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <SwitchRow
              title="Endereço e telefone"
              description="Vêm de Dados da clínica. O telefone vira botão de WhatsApp quando é celular."
              checked={page.show_contact}
              onChange={(value) => void toggle({ show_contact: value }, value ? "Contato visível na página." : "Contato escondido.")}
            />
            <SwitchRow
              title="Valor da sessão"
              description="O valor de referência de cada profissional. Também vira o valor de quem é paciente novo."
              checked={page.show_price}
              onChange={(value) => void toggle({ show_price: value }, value ? "Valor visível na página." : "Valor escondido.")}
            />
          </div>
        </SettingsCard>

        <SettingsCard title="Perguntas frequentes" description="Aparecem no fim da página. Até 8.">
          <FaqEditor items={form.faq} onChange={(faq) => set("faq", faq)} error={errors.faq} />
        </SettingsCard>

        <SettingsCard title="Profissionais na página" description="Cada um abre a própria agenda. Aqui você escolhe quem aparece.">
          <ul className="divide-y divide-border">
            {page.professionals.map((person) => (
              <li key={person.id} className="flex items-center gap-3 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{person.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {!person.is_open ? "Ainda não abriu a agenda" : person.is_listed ? "Aparece na página" : "Escondido pela gestão"}
                  </span>
                </span>
                {person.is_open ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={list.isPending}
                    onClick={() =>
                      list.mutate(
                        { therapist: person.id, listed: !person.is_listed },
                        { onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar.")) },
                      )
                    }
                  >
                    {person.is_listed ? "Esconder" : "Mostrar"}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
          <Link href="/dashboard/agenda/agendamento-online" className="mt-2 inline-block text-sm font-medium text-primary hover:underline">
            Abrir ou ajustar a minha agenda online
          </Link>
        </SettingsCard>

        <SettingsCard title="Aparência">
          <div className="grid gap-5">
            <Preview name={clinic.data?.name ?? ""} form={form} logo={logo} banner={banner} />
            <div className="grid gap-5 sm:grid-cols-2">
              <ImagePicker
                src={page.has_logo ? bookingImageUrl("logo", page.image_version) : null}
                alt="Logo da página"
                fallback={<ImageIcon className="size-6" />}
                shape="rounded"
                title="Logo"
                hint={page.has_clinic_logo && !page.has_logo ? "Usando a logo da clínica." : "JPG, PNG ou WebP de até 2 MB."}
                uploading={upload.isPending && upload.variables?.kind === "logo"}
                removing={remove.isPending && remove.variables === "logo"}
                onUpload={(file) => upload.mutateAsync({ kind: "logo", file })}
                onRemove={() => remove.mutateAsync("logo")}
                removeTitle="Remover a logo da página?"
              />
              <ImagePicker
                src={banner}
                alt="Banner da página"
                fallback={<ImageIcon className="size-6" />}
                shape="rounded"
                title="Banner"
                hint="Imagem larga, de até 2 MB."
                uploading={upload.isPending && upload.variables?.kind === "banner"}
                removing={remove.isPending && remove.variables === "banner"}
                onUpload={(file) => upload.mutateAsync({ kind: "banner", file })}
                onRemove={() => remove.mutateAsync("banner")}
                removeTitle="Remover o banner da página?"
              />
              {color("primary_color", "Cor principal", "Botões e horários escolhidos.")}
              {color("secondary_color", "Cor secundária", "Faixa do topo, quando não há banner.")}
            </div>
            {text("welcome", "Boas-vindas", 300, 2, "Seja bem-vindo(a)! Escolha um horário em poucos passos.")}
            {text("description", "Sobre a clínica", 1500, 4, "Especialidades, localização e o que esperar do primeiro encontro.")}
          </div>
        </SettingsCard>

        <SettingsCard title="Política de cancelamento">
          {text(
            "policy",
            "Texto",
            3000,
            5,
            "Ex.: avise com 24 horas de antecedência para remarcar sem custo.",
            "Se preenchida, a pessoa precisa aceitar antes de pedir o horário.",
          )}
        </SettingsCard>
      </fieldset>
      {editable ? (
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

function Preview({ name, form, logo, banner }: { name: string; form: BookingForm; logo: string | null; banner: string | null }) {
  return (
    <div
      role="img"
      aria-label="Prévia do topo da página de agendamento"
      style={brandStyle(form.primary_color, form.secondary_color) as React.CSSProperties}
      className="overflow-hidden rounded-2xl border border-border bg-background"
    >
      <div className="h-24 bg-[var(--clinic-band,var(--color-secondary))]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {banner ? <img src={banner} alt="" className="size-full object-cover" /> : null}
      </div>
      <div className="px-5 pb-5">
        <span className="-mt-8 grid size-16 place-items-center overflow-hidden rounded-2xl border-4 border-background bg-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" className="size-full object-contain" /> : <ImageIcon className="size-5 text-muted-foreground" />}
        </span>
        <p className="mt-2 font-medium">{name}</p>
        <p className="text-[13px] text-muted-foreground">{form.welcome || "Escolha um horário"}</p>
        <span className="mt-3 inline-flex rounded-full bg-[var(--clinic,var(--color-primary))] px-4 py-2 text-[13px] font-medium text-[var(--on-clinic,var(--color-primary-foreground))]">
          Pedir este horário
        </span>
      </div>
    </div>
  );
}

const FAQ_EXAMPLES = ["Como é a primeira sessão?", "Atendem convênio?", "Emitem recibo para reembolso?"];

function FaqEditor({
  items,
  onChange,
  error,
}: {
  items: BookingPageSettings["faq"];
  onChange: (items: BookingPageSettings["faq"]) => void;
  error?: string;
}) {
  const update = (index: number, patch: Partial<BookingPageSettings["faq"][number]>) =>
    onChange(items.map((item, position) => (position === index ? { ...item, ...patch } : item)));
  return (
    <div className="grid gap-3">
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma pergunta ainda. Exemplos: {FAQ_EXAMPLES.join(" ")}</p>
      ) : null}
      {items.map((item, index) => (
        <div key={index} className="grid gap-2 rounded-2xl border border-border p-3">
          <div className="flex gap-2">
            <input
              aria-label={`Pergunta ${index + 1}`}
              maxLength={120}
              placeholder={FAQ_EXAMPLES[index % FAQ_EXAMPLES.length]}
              className={fieldControlClass}
              value={item.question}
              onChange={(event) => update(index, { question: event.target.value })}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={`Remover pergunta ${index + 1}`}
              onClick={() => onChange(items.filter((_, position) => position !== index))}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </div>
          <textarea
            aria-label={`Resposta ${index + 1}`}
            rows={2}
            maxLength={600}
            placeholder="Resposta curta e direta."
            className={fieldTextareaClass}
            value={item.answer}
            onChange={(event) => update(index, { answer: event.target.value })}
          />
        </div>
      ))}
      {error ? (
        <p role="alert" className="text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      {items.length < 8 ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="justify-self-start"
          leftIcon={<Plus className="size-4" />}
          onClick={() => onChange([...items, { question: "", answer: "" }])}
        >
          Adicionar pergunta
        </Button>
      ) : null}
    </div>
  );
}
