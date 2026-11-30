"use client";

import * as React from "react";
import { Cake, CalendarX2, Clock3, Copy, PhoneCall, Receipt, Smartphone, Timer, UserX, Wifi, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass, fieldTextareaClass } from "@/lib/form-styles";
import { isValidPhone, maskPhone } from "@/lib/masks";
import { cn } from "@/lib/utils";

import { EditorActions } from "../components/catalog-list";
import { Field, ReadOnlyNotice, SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import {
  previewMessage,
  unknownMessageVariables,
  useUpdateWhatsApp,
  useWhatsApp,
  VARIABLE_LABELS,
  type WhatsAppConfig,
  type WhatsAppMessage,
  type WhatsAppMessageKey,
  type WhatsAppMode,
  type WhatsAppUpdate,
} from "../whatsapp";

const TEXT: Record<WhatsAppMessageKey, { title: string; description: string; icon: LucideIcon }> = {
  reminder: { title: "Lembrete de consulta", description: "Antes da sessão, com link para confirmar.", icon: Clock3 },
  reminder_2h: { title: "Segundo lembrete", description: "Duas horas antes da sessão.", icon: Timer },
  birthday: { title: "Aniversário", description: "Parabéns no dia, a partir das 9h da clínica.", icon: Cake },
  payment: {
    title: "Lembrete de cobrança",
    description: "Antes do vencimento, para o responsável financeiro, o responsável legal ou o paciente, nesta ordem.",
    icon: Receipt,
  },
  cancel: {
    title: "Aviso de cancelamento",
    description: "Ao cancelar uma sessão, a agenda oferece avisar o paciente. Cancelamento em série não avisa.",
    icon: CalendarX2,
  },
  clinic_alert: {
    title: "Paciente avisou que não vai",
    description: "Além do sino, manda o aviso para um telefone da clínica, sem o nome do paciente.",
    icon: UserX,
  },
};

function leadLabel(key: WhatsAppMessageKey, lead: number) {
  if (key === "payment") return lead === 1 ? "1 dia antes" : `${lead} dias antes`;
  return lead >= 48 ? `${lead / 24} dias antes` : `${lead} horas antes`;
}

export function WhatsAppSection() {
  const query = useWhatsApp();
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data) {
    return (
      <SectionError
        message={getPublicErrorMessage(query.error, "Não foi possível carregar o WhatsApp.")}
        onRetry={() => void query.refetch()}
      />
    );
  }
  return <Content data={query.data} />;
}

function Content({ data }: { data: WhatsAppConfig }) {
  const update = useUpdateWhatsApp();
  const [editing, setEditing] = React.useState<WhatsAppMessageKey | null>(null);
  const [askPhone, setAskPhone] = React.useState(false);
  const locked = !data.can_manage || update.isPending;
  const edited = data.messages.find((item) => item.key === editing);

  async function apply(payload: WhatsAppUpdate, success: string) {
    try {
      await update.mutateAsync(payload);
      toast.success(success);
      return true;
    } catch (error) {
      const fields = fieldErrorsFrom(error);
      toast.error(Object.values(fields)[0] ?? getPublicErrorMessage(error, "Não foi possível salvar."));
      return false;
    }
  }

  function toggle(message: WhatsAppMessage) {
    const enabled = !message.enabled;
    if (message.key === "clinic_alert" && enabled && !data.clinic_phone) {
      setAskPhone(true);
      return;
    }
    void apply(
      { message: { key: message.key, enabled } },
      enabled ? `${TEXT[message.key].title}: ligado.` : `${TEXT[message.key].title}: desligado. O que estava na fila foi retirado.`,
    );
  }

  const needsTemplate = data.mode === "whatsapp";
  return (
    <div className="space-y-5">
      {!data.can_manage ? <ReadOnlyNotice>Seu papel permite ver o WhatsApp da clínica, mas não alterar.</ReadOnlyNotice> : null}
      <SettingsCard title="Como as mensagens saem">
        <div role="radiogroup" aria-label="Como as mensagens saem" className="grid gap-3 sm:grid-cols-2">
          <ModeCard
            icon={Smartphone}
            title="Pelo seu WhatsApp"
            note="O Elo prepara a mensagem em Comunicações. Você abre e envia com um toque, sem custo."
            on={data.mode === "whatsapp_manual"}
            disabled={locked}
            onSelect={() => void apply({ mode: "whatsapp_manual" }, "Modo atualizado.")}
          />
          <ModeCard
            icon={Wifi}
            title="Número conectado"
            note={
              !data.plan_allows_api
                ? "Seu plano atual não inclui WhatsApp Business."
                : data.api_ready
                  ? `Envio automático pela API oficial${data.api_number ? ` (${data.api_number})` : ""}. A Meta cobra por conversa.`
                  : "Envio automático pela API oficial. Conecte o número primeiro."
            }
            on={data.mode === "whatsapp"}
            disabled={locked || !data.api_ready || !data.plan_allows_api}
            onSelect={() => void apply({ mode: "whatsapp" }, "Modo atualizado.")}
          />
        </div>
        {!data.api_ready && data.plan_allows_api ? (
          <Link href="/dashboard/comunicacoes" className="mt-3 inline-block rounded text-sm font-medium text-primary hover:underline">
            Conectar um número em Comunicações, Canais
          </Link>
        ) : null}
        {data.mode === "whatsapp" && !data.api_ready ? (
          <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
            O número não está conectado. As mensagens vão falhar até você reconectar ou voltar ao envio pelo seu WhatsApp.
          </p>
        ) : null}
        {needsTemplate ? (
          <p className="mt-3 rounded-xl bg-info-soft px-3.5 py-2.5 text-[13px] text-info">
            A Meta só entrega mensagens iniciadas pela clínica quando usam um modelo aprovado. Abra cada mensagem, copie o
            texto, cadastre no Gerenciador do WhatsApp e informe o nome do modelo.
          </p>
        ) : null}
      </SettingsCard>

      <SettingsCard title="Mensagens" description="Cada interruptor salva na hora. Nada sai sem você ligar.">
        <ul className="divide-y divide-border">
          {data.messages.map((message) => {
            const { title, description, icon: Icon } = TEXT[message.key];
            const apiOnly = message.key === "clinic_alert" && data.mode !== "whatsapp";
            return (
              <li key={message.key} className="flex items-start gap-3 py-4 first:pt-1">
                <span
                  className={cn(
                    "mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl transition-colors",
                    message.enabled ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground",
                  )}
                  aria-hidden="true"
                >
                  <Icon className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-xs text-muted-foreground">
                    {description}
                    {apiOnly ? " Precisa de um número conectado." : ""}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
                    {message.leads.length ? (
                      <select
                        aria-label={`${title}: antecedência`}
                        disabled={locked}
                        className={cn(fieldSelectClass, "h-9 w-auto")}
                        value={message.lead}
                        onChange={(event) =>
                          void apply({ message: { key: message.key, lead: Number(event.target.value) } }, "Antecedência atualizada.")
                        }
                      >
                        {message.leads.map((lead) => (
                          <option key={lead} value={lead}>
                            {leadLabel(message.key, lead)}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <button type="button" onClick={() => setEditing(message.key)} className={linkButton}>
                      {data.can_manage ? "Editar mensagem" : "Ver mensagem"}
                    </button>
                    {message.key === "clinic_alert" && data.clinic_phone ? (
                      <button type="button" disabled={locked} onClick={() => setAskPhone(true)} className={linkButton}>
                        {maskPhone(data.clinic_phone.replace(/^55/, ""))}
                      </button>
                    ) : null}
                    {needsTemplate && message.enabled && !message.meta_name ? (
                      <span className="rounded-full bg-warning-soft px-2.5 py-0.5 text-xs text-warning">Falta o modelo da Meta</span>
                    ) : null}
                    {message.enabled && message.email_active ? (
                      <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs text-muted-foreground">Também sai por e-mail</span>
                    ) : null}
                  </div>
                </div>
                <Switch
                  label={title}
                  checked={message.enabled}
                  disabled={locked || (apiOnly && !message.enabled)}
                  onChange={() => toggle(message)}
                />
              </li>
            );
          })}
        </ul>
      </SettingsCard>

      <OtpCard data={data} locked={locked} apply={apply} />

      {edited ? <MessageEditor message={edited} data={data} onClose={() => setEditing(null)} /> : null}
      {askPhone ? (
        <PhoneModal
          current={data.clinic_phone}
          saving={update.isPending}
          onClose={() => setAskPhone(false)}
          onSave={async (phone) => {
            const turnOn = !data.clinic_phone;
            const ok = await apply(
              { clinic_phone: phone, ...(turnOn ? { message: { key: "clinic_alert", enabled: true } } : {}) },
              turnOn ? "Aviso ligado." : "Telefone atualizado.",
            );
            if (ok) setAskPhone(false);
          }}
        />
      ) : null}
    </div>
  );
}

const linkButton =
  "rounded font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

function ModeCard({
  icon: Icon,
  title,
  note,
  on,
  disabled,
  onSelect,
}: {
  icon: LucideIcon;
  title: string;
  note: string;
  on: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      disabled={disabled && !on}
      onClick={() => (on || disabled ? undefined : onSelect())}
      className={cn(
        "flex items-start gap-3 rounded-2xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
        on ? "border-primary bg-primary-soft" : "border-border hover:bg-secondary/60",
      )}
    >
      <Icon className={cn("mt-0.5 size-5 shrink-0", on ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{note}</span>
      </span>
    </button>
  );
}

function Switch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        "mt-1 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        checked ? "border-success bg-success" : "border-border bg-secondary",
      )}
    >
      <span className={cn("size-4 rounded-full bg-background shadow-sm transition-transform", checked ? "translate-x-6" : "translate-x-1")} />
    </button>
  );
}

function MessageEditor({ message, data, onClose }: { message: WhatsAppMessage; data: WhatsAppConfig; onClose: () => void }) {
  const update = useUpdateWhatsApp();
  const [body, setBody] = React.useState(message.body);
  const [metaName, setMetaName] = React.useState(message.meta_name);
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const area = React.useRef<HTMLTextAreaElement>(null);
  const changed = body !== message.body;

  function insert(name: string) {
    const token = `{{${name}}}`;
    const start = area.current?.selectionStart ?? body.length;
    const end = area.current?.selectionEnd ?? start;
    setBody(body.slice(0, start) + token + body.slice(end));
    window.setTimeout(() => {
      area.current?.focus();
      area.current?.setSelectionRange(start + token.length, start + token.length);
    }, 0);
  }

  async function submit() {
    const local: FieldErrors = {};
    const unknown = unknownMessageVariables(body, message.variables);
    if (!body.trim()) local.body = "Escreva o texto da mensagem.";
    else if (unknown.length) local.body = `Variável não disponível aqui: ${unknown.map((name) => `{{${name}}}`).join(", ")}`;
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      await update.mutateAsync({
        message: { key: message.key, ...(changed ? { body } : {}), ...(metaName !== message.meta_name ? { meta_name: metaName } : {}) },
      });
      toast.success("Mensagem salva.");
      onClose();
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar."));
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={TEXT[message.key].title} className="max-w-2xl">
      <form
        noValidate
        className="grid gap-5 text-foreground"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="grid content-start gap-2">
            <Field label="Texto" required error={errors.body}>
              {(props) => (
                <textarea
                  {...props}
                  ref={area}
                  readOnly={!data.can_manage}
                  maxLength={1000}
                  rows={9}
                  className={cn(fieldTextareaClass, "min-h-48")}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
              )}
            </Field>
            {data.can_manage ? (
              <div className="flex flex-wrap gap-1.5">
                {message.variables.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => insert(name)}
                    className="rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground transition hover:border-primary/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    + {VARIABLE_LABELS[name] ?? name}
                  </button>
                ))}
              </div>
            ) : null}
            {data.can_manage && body !== message.default_body ? (
              <button type="button" onClick={() => setBody(message.default_body)} className={cn(linkButton, "justify-self-start text-[13px]")}>
                Voltar ao texto original
              </button>
            ) : null}
          </div>
          <div className="grid content-start gap-2">
            <span className="text-[13px] font-medium">Como chega</span>
            {/* Balão com as cores do aplicativo, igual nos dois temas. */}
            <div className="rounded-2xl bg-[#E5DDD5] p-4">
              <p className="whitespace-pre-wrap rounded-xl rounded-tl-sm bg-white p-3 text-[13px] leading-5 text-[#111B21] shadow-sm [overflow-wrap:anywhere]">
                {previewMessage(body) || "Escreva o texto ao lado."}
              </p>
            </div>
            <p className="text-xs text-muted-foreground">Dados de exemplo. Não escreva nada clínico.</p>
          </div>
        </div>
        {data.mode === "whatsapp" ? (
          <div className="grid gap-3 rounded-2xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] font-medium">Modelo da Meta</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={changed}
                leftIcon={<Copy className="size-4" />}
                onClick={() =>
                  navigator.clipboard
                    .writeText(message.meta_text)
                    .then(() => toast.success("Texto copiado."))
                    .catch(() => toast.error("Não foi possível copiar."))
                }
              >
                Copiar texto para a Meta
              </Button>
            </div>
            <Field
              label="Nome do modelo aprovado"
              optional
              error={errors.meta_name}
              hint={
                changed
                  ? "Salve o texto antes de copiar. Se o modelo já foi aprovado, o texto novo precisa de outra aprovação."
                  : "Idioma português (BR). Sem modelo, a Meta só entrega a quem escreveu nas últimas 24 horas."
              }
            >
              {(props) => (
                <input
                  {...props}
                  readOnly={!data.can_manage}
                  className={cn(fieldControlClass, "font-mono")}
                  placeholder="lembrete_consulta"
                  value={metaName}
                  onChange={(event) => setMetaName(event.target.value.toLowerCase())}
                />
              )}
            </Field>
          </div>
        ) : null}
        {data.can_manage ? <EditorActions saving={update.isPending} onClose={onClose} /> : null}
      </form>
    </Modal>
  );
}

function OtpCard({
  data,
  locked,
  apply,
}: {
  data: WhatsAppConfig;
  locked: boolean;
  apply: (payload: WhatsAppUpdate, success: string) => Promise<boolean>;
}) {
  const [name, setName] = React.useState(data.otp_meta_name);
  if (!data.api_ready) return null;
  return (
    <SettingsCard
      title="Código do agendamento online"
      description="Modelo de autenticação da Meta, com botão de copiar código. Permite exigir a verificação do telefone na página pública."
    >
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void apply({ otp_meta_name: name }, name ? "Modelo salvo." : "Modelo removido.");
        }}
      >
        <Field label="Nome do modelo aprovado" optional className="min-w-56 flex-1">
          {(props) => (
            <input
              {...props}
              readOnly={!data.can_manage}
              className={cn(fieldControlClass, "font-mono")}
              placeholder="codigo_agendamento"
              value={name}
              onChange={(event) => setName(event.target.value.toLowerCase())}
            />
          )}
        </Field>
        <Button type="submit" variant="outline" disabled={locked || name === data.otp_meta_name}>
          Salvar
        </Button>
      </form>
    </SettingsCard>
  );
}

function PhoneModal({
  current,
  saving,
  onClose,
  onSave,
}: {
  current: string;
  saving: boolean;
  onClose: () => void;
  onSave: (phone: string) => Promise<void>;
}) {
  const [phone, setPhone] = React.useState(current ? maskPhone(current.replace(/^55/, "")) : "");
  const [error, setError] = React.useState("");
  return (
    <Modal isOpen onClose={onClose} title="Telefone que recebe o aviso" description="Use um número da clínica, com WhatsApp.">
      <form
        noValidate
        className="grid gap-4 text-foreground"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isValidPhone(phone)) {
            setError("Use DDD e número, por exemplo (11) 93456-7890.");
            return;
          }
          setError("");
          void onSave(phone);
        }}
      >
        <Field label="Telefone" required error={error}>
          {(props) => (
            <span className="relative block">
              <PhoneCall className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                {...props}
                type="tel"
                autoFocus
                className={cn(fieldControlClass, "pl-9")}
                value={phone}
                onChange={(event) => setPhone(maskPhone(event.target.value))}
              />
            </span>
          )}
        </Field>
        <EditorActions saving={saving} onClose={onClose} />
      </form>
    </Modal>
  );
}
