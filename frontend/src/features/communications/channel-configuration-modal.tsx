"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FlaskConical,
  Loader2,
  Power,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  getPublicErrorMessage,
  getPublicIntegrationError,
} from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";
import {
  communicationChannelLabel,
  communicationConnectionStatusLabel,
} from "./communications.utils";
import {
  useRemoveCommunicationChannel,
  useSendCommunicationChannelTest,
  useTestCommunicationChannelConnection,
  useToggleCommunicationChannel,
  useUpdateCommunicationChannel,
} from "./use-communications";
import type {
  ChannelConfigurationField,
  CommunicationChannelConfig,
  UpdateChannelConfigurationPayload,
} from "./types";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { providerSetupGuide, testDestinationLabel } from "./channel-setup-guide";

const steps = [
  "Provedor",
  "Credenciais",
  "Remetente",
  "Preferências",
  "Teste",
  "Ativação",
];

const senderFields = new Set([
  "sender",
  "sender_name",
  "sender_email",
  "reply_to",
  "phone_number",
]);

const preferenceFields = new Set([
  "signature",
  "tracking_enabled",
  "desktop_enabled",
  "sound_enabled",
  "duration_seconds",
  "open_in_web",
  "country_code",
  "timeout",
  "monthly_limit",
  "default_language",
  "api_version",
]);

function initialMetadata(
  config: CommunicationChannelConfig,
  providerId: string,
) {
  const provider = (config.available_providers ?? []).find(
    (item) => item.id === providerId,
  );
  const defaults = Object.fromEntries(
    (provider?.fields ?? [])
      .filter((field) => !field.secret && field.default !== undefined)
      .map((field) => [field.name, field.default as string | number | boolean]),
  );
  return { ...defaults, ...(config.metadata ?? {}) };
}

function fieldAutoComplete(field: ChannelConfigurationField): string {
  if (field.kind === "password") return "new-password";
  if (field.kind === "email") return "email";
  if (field.kind === "tel") return "tel";
  return "off";
}

/** Atalhos de SMTP: preenchem servidor, porta e segurança. */
const SMTP_PRESETS = [
  { id: "sendpulse", label: "SendPulse", host: "smtp-pulse.com", port: 587, security: "tls" },
  { id: "brevo", label: "Brevo", host: "smtp-relay.brevo.com", port: 587, security: "tls" },
  { id: "gmail", label: "Gmail", host: "smtp.gmail.com", port: 587, security: "tls" },
  { id: "outlook", label: "Outlook / Hotmail", host: "smtp-mail.outlook.com", port: 587, security: "tls" },
  { id: "office365", label: "Microsoft 365", host: "smtp.office365.com", port: 587, security: "tls" },
  { id: "yahoo", label: "Yahoo", host: "smtp.mail.yahoo.com", port: 465, security: "ssl" },
  { id: "zoho", label: "Zoho", host: "smtp.zoho.com", port: 587, security: "tls" },
  { id: "hostinger", label: "Hostinger", host: "smtp.hostinger.com", port: 465, security: "ssl" },
] as const;

export function ChannelConfigurationModal({
  channel,
  onClose,
  emailSimulated = false,
}: {
  channel: CommunicationChannelConfig;
  onClose: () => void;
  /** O e-mail da plataforma está em modo de teste neste servidor. */
  emailSimulated?: boolean;
}) {
  const confirm = useConfirm();
  const panelRef = useRef<HTMLDivElement>(null);
  const [currentChannel, setCurrentChannel] = useState(channel);
  const availableProviders = currentChannel.available_providers ?? [];
  const initialProvider =
    currentChannel.provider || availableProviders[0]?.id || "";
  const [step, setStep] = useState(0);
  const [providerId, setProviderId] = useState(initialProvider);
  const [metadata, setMetadata] = useState<
    Record<string, string | number | boolean>
  >(() => initialMetadata(currentChannel, initialProvider));
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [manualTestUrl, setManualTestUrl] = useState<string | null>(null);
  const updateChannel = useUpdateCommunicationChannel();
  const testConnection = useTestCommunicationChannelConnection();
  const sendTest = useSendCommunicationChannelTest();
  const toggleChannel = useToggleCommunicationChannel();
  const removeChannel = useRemoveCommunicationChannel();
  const provider = availableProviders.find((item) => item.id === providerId);
  const pending =
    updateChannel.isPending ||
    testConnection.isPending ||
    sendTest.isPending ||
    toggleChannel.isPending ||
    removeChannel.isPending;

  const technicalFields = (provider?.fields ?? []).filter(
    (field) =>
      !field.secret &&
      !senderFields.has(field.name) &&
      !preferenceFields.has(field.name),
  );
  const credentialFields = (provider?.fields ?? []).filter(
    (field) => field.secret,
  );
  const senderConfigurationFields = (provider?.fields ?? []).filter(
    (field) => !field.secret && senderFields.has(field.name),
  );
  const preferenceConfigurationFields = (provider?.fields ?? []).filter(
    (field) => !field.secret && preferenceFields.has(field.name),
  );

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) onClose();
      if (event.key !== "Tab" || !panelRef.current) return;
      const items = panelRef.current.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])",
      );
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    const focusTimer = window.setTimeout(
      () =>
        panelRef.current
          ?.querySelector<HTMLElement>("button:not(:disabled)")
          ?.focus(),
      0,
    );

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus();
    };
  }, [onClose, pending]);

  function selectProvider(nextProvider: string) {
    setProviderId(nextProvider);
    setMetadata(initialMetadata(currentChannel, nextProvider));
    setSecrets({});
    setManualTestUrl(null);
  }

  function updateField(
    field: ChannelConfigurationField,
    value: string | number | boolean,
  ) {
    if (field.secret) {
      setSecrets((current) => ({ ...current, [field.name]: String(value) }));
      return;
    }
    setMetadata((current) => {
      const next = { ...current, [field.name]: value };
      // TLS e SSL não podem ficar ligados juntos: ligar um desliga o outro.
      if (field.name === "use_tls" && value === true) next.use_ssl = false;
      if (field.name === "use_ssl" && value === true) next.use_tls = false;
      return next;
    });
  }

  function applySmtpPreset(preset: (typeof SMTP_PRESETS)[number]) {
    setMetadata((current) => ({
      ...current,
      host: preset.host,
      port: preset.port,
      use_tls: preset.security === "tls",
      use_ssl: preset.security === "ssl",
    }));
  }

  async function save(saveAsDraft: boolean, showToast = true) {
    if (!providerId) {
      toast.error("Selecione um provedor.");
      return null;
    }
    const providerChanged = Boolean(
      currentChannel.provider && currentChannel.provider !== providerId,
    );
    const confirmed =
      !providerChanged ||
      !currentChannel.is_active ||
      (await confirm({
        title: "Trocar o provedor?",
        description: "O canal atual será desativado até a nova configuração ser validada.",
        confirmLabel: "Trocar provedor",
      }));
    if (!confirmed) return null;

    const payload: UpdateChannelConfigurationPayload = {
      provider: providerId,
      metadata,
      secrets: Object.fromEntries(
        Object.entries(secrets).filter(
          ([, value]) => String(value).trim() !== "",
        ),
      ),
      sender: String(metadata.sender_email || metadata.sender || ""),
      public_identifier: String(
        metadata.phone_number_id || metadata.account_sid || "",
      ),
      save_as_draft: saveAsDraft,
      confirm_provider_change: providerChanged && currentChannel.is_active,
    };

    try {
      const result = await updateChannel.mutateAsync({
        channel: currentChannel.channel,
        payload,
      });
      setCurrentChannel(result);
      setSecrets({});
      if (showToast) {
        toast.success(
          saveAsDraft
            ? "Configuração salva como rascunho."
            : "Configuração salva. Agora valide a conexão.",
        );
      }
      return result;
    } catch (error) {
      toast.error(
        getPublicErrorMessage(
          error,
          "Não foi possível salvar a configuração. Revise os campos e tente novamente.",
        ),
      );
      return null;
    }
  }

  async function handleTestConnection() {
    const saved = await save(false, false);
    if (!saved) return;
    try {
      const result = await testConnection.mutateAsync(currentChannel.channel);
      setCurrentChannel(result);
      toast.success("Conexão validada com sucesso.");
    } catch (error) {
      toast.error(
        getPublicErrorMessage(
          error,
          "Não foi possível validar a conexão. Revise os dados e tente novamente.",
        ),
      );
    }
  }

  async function handleSendTest() {
    const saved = await save(false, false);
    if (!saved) return;
    try {
      const result = await sendTest.mutateAsync({
        channel: currentChannel.channel,
      });
      setCurrentChannel(result.channel);
      const manualUrl = result.test.metadata.manual_url;
      setManualTestUrl(manualUrl || null);
      if (result.test.metadata.simulated) {
        toast.warning(
          "Teste simulado: o e-mail apareceu só no terminal do servidor e nada foi entregue. Para envio real, use um SMTP próprio ou configure o e-mail do servidor.",
          { duration: 9000 },
        );
        return;
      }
      toast.success(
        manualUrl
          ? "Link de teste preparado. O envio continua manual."
          : "Mensagem de teste processada.",
      );
    } catch (error) {
      toast.error(
        getPublicErrorMessage(
          error,
          "Não foi possível processar a mensagem de teste.",
        ),
      );
    }
  }

  async function handleToggle() {
    try {
      const result = await toggleChannel.mutateAsync({
        channel: currentChannel.channel,
        active: !currentChannel.is_active,
      });
      setCurrentChannel(result);
      toast.success(
        currentChannel.is_active ? "Canal desativado." : "Canal ativado.",
      );
    } catch (error) {
      toast.error(
        getPublicErrorMessage(error, "Não foi possível alterar o estado do canal."),
      );
    }
  }

  async function handleRemove() {
    if (
      !(await confirm({
        title: "Remover esta configuração?",
        description: "As credenciais guardadas serão apagadas.",
        confirmLabel: "Remover",
        tone: "danger",
      }))
    ) {
      return;
    }
    try {
      await removeChannel.mutateAsync(currentChannel.channel);
      toast.success("Configuração removida.");
      onClose();
    } catch (error) {
      toast.error(
        getPublicErrorMessage(error, "Não foi possível remover a configuração."),
      );
    }
  }

  function renderField(field: ChannelConfigurationField) {
    const configuredSecret =
      field.secret && Boolean(currentChannel.credential_state?.[field.name]);
    const currentValue = field.secret
      ? (secrets[field.name] ?? "")
      : (metadata[field.name] ?? field.default ?? "");
    const fieldId = `channel-field-${field.name}`;
    const hintId = configuredSecret ? `${fieldId}-configured` : undefined;
    const commonClass = fieldControlClass;

    return (
      <div key={field.name} className="grid gap-2">
        <label
          htmlFor={fieldId}
          className="flex items-baseline gap-0.5 text-sm font-medium text-foreground"
        >
          {field.label}
          {field.required && (
            <span aria-hidden="true" className="text-primary">
              *
            </span>
          )}
        </label>
        {field.kind === "boolean" ? (
          <label
            htmlFor={fieldId}
            className={cn(fieldControlClass, "flex cursor-pointer items-center gap-3")}
          >
            <input
              id={fieldId}
              type="checkbox"
              checked={Boolean(currentValue)}
              disabled={field.read_only || pending}
              onChange={(event) => updateField(field, event.target.checked)}
            />
            <span className="text-sm font-normal text-muted-foreground">
              {Boolean(currentValue) ? "Ativado" : "Desativado"}
            </span>
          </label>
        ) : field.kind === "textarea" ? (
          <textarea
            id={fieldId}
            className={cn(fieldTextareaClass, "min-h-28")}
            value={String(currentValue)}
            disabled={field.read_only || pending}
            placeholder={field.placeholder}
            aria-describedby={hintId}
            onChange={(event) => updateField(field, event.target.value)}
          />
        ) : (
          <input
            id={fieldId}
            className={commonClass}
            type={
              field.kind === "number"
                ? "number"
                : field.kind === "password"
                  ? "password"
                  : field.kind === "email"
                    ? "email"
                    : field.kind === "tel"
                      ? "tel"
                      : field.kind === "url"
                        ? "url"
                        : "text"
            }
            value={String(currentValue)}
            disabled={field.read_only || pending}
            autoComplete={fieldAutoComplete(field)}
            aria-describedby={hintId}
            placeholder={
              configuredSecret
                ? "Credencial já configurada — deixe vazio para manter"
                : field.placeholder
            }
            onChange={(event) =>
              updateField(
                field,
                field.kind === "number"
                  ? Number(event.target.value)
                  : event.target.value,
              )
            }
          />
        )}
        {field.help && !configuredSecret && (
          <span className="text-xs font-normal text-muted-foreground">{field.help}</span>
        )}
        {configuredSecret && (
          <span id={hintId} className="text-xs font-normal text-success">
            Credencial protegida e já configurada.
          </span>
        )}
      </div>
    );
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex justify-end" role="presentation">
      <button
        type="button"
        className="absolute inset-0 bg-black/65"
        aria-label="Fechar configuração do canal"
        onClick={() => {
          if (!pending) onClose();
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="channel-configuration-title"
        aria-describedby="channel-configuration-description"
        className="relative flex h-dvh w-full max-w-3xl flex-col border-l border-border bg-card shadow-2xl"
      >
        <header className="flex items-start justify-between border-b border-border px-5 py-4 sm:px-7">
          <div>
            <p className="text-xs font-bold text-primary">
              Configuração de canal
            </p>
            <h2
              id="channel-configuration-title"
              className="mt-1 text-xl font-bold text-foreground"
            >
              {communicationChannelLabel[currentChannel.channel]}
            </h2>
            <p
              id="channel-configuration-description"
              className="mt-1 text-xs text-muted-foreground"
            >
              Credenciais nunca são retornadas; somente o estado de configuração
              é exibido.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-lg p-2 text-muted-foreground hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Fechar"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="overflow-x-auto border-b border-border px-5 py-4 sm:px-7">
          <ol className="flex min-w-[650px] items-center gap-2">
            {steps.map((label, index) => (
              <li key={label} className="flex flex-1 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(index)}
                  disabled={pending}
                  className={cn(
                    "grid h-8 w-8 shrink-0 place-items-center rounded-full border text-xs font-bold",
                    step === index
                      ? "border-primary bg-primary text-primary-foreground"
                      : index < step
                        ? "border-success bg-success/10 text-success"
                        : "border-border bg-background text-muted-foreground",
                  )}
                  aria-label={`Ir para etapa ${index + 1}: ${label}`}
                  aria-current={step === index ? "step" : undefined}
                >
                  {index < step ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </button>
                <span
                  className={cn(
                    "text-xs font-semibold",
                    step === index
                      ? "text-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {label}
                </span>
                {index < steps.length - 1 && (
                  <span className="h-px flex-1 bg-border" aria-hidden="true" />
                )}
              </li>
            ))}
          </ol>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-7">
          {step === 0 && (
            <section>
              <h3 className="text-sm font-bold">Selecione o provedor</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Escolha como este canal será conectado ao Elo Terapêutico.
              </p>
              <div className="mt-5 grid gap-3">
                {availableProviders.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectProvider(item.id)}
                    disabled={pending}
                    className={cn(
                      "rounded-xl border p-4 text-left transition",
                      providerId === item.id
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-primary/40",
                    )}
                    aria-pressed={providerId === item.id}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-bold">{item.label}</span>
                      {providerId === item.id && (
                        <CheckCircle2
                          className="h-5 w-5 text-primary"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {item.description}
                    </p>
                    {emailSimulated && item.id === "django_email" && (
                      <p className="mt-2 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
                        Neste servidor o e-mail da plataforma está em modo de teste: nada é entregue. Para
                        enviar de verdade, escolha SMTP personalizado.
                      </p>
                    )}
                  </button>
                ))}
                {availableProviders.length === 0 && (
                  <div
                    className="rounded-xl border border-warning/30 bg-warning/5 p-4 text-xs text-muted-foreground"
                    role="status"
                  >
                    Não foi possível carregar os provedores disponíveis. Atualize
                    a página e tente novamente.
                  </div>
                )}
              </div>
              {provider && <SetupGuide providerId={provider.id} />}
              {provider && (
                <div className="mt-5 rounded-xl border border-primary/20 bg-primary/5 p-4 text-xs text-muted-foreground">
                  <ShieldCheck
                    className="mr-2 inline h-4 w-4 text-primary"
                    aria-hidden="true"
                  />
                  {provider.instructions}
                </div>
              )}
            </section>
          )}

          {step === 1 && (
            <section>
              <h3 className="text-sm font-bold">Credenciais e identificação</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Campos de credenciais vazios preservam o valor protegido já
                configurado.
              </p>
              {providerId === "smtp" && (
                <div className="mt-4 grid gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Seu e-mail é de qual provedor? Preenchemos servidor, porta e segurança.
                  </span>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atalhos de provedor SMTP">
                    {SMTP_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={pending}
                        onClick={() => applySmtpPreset(preset)}
                        aria-pressed={metadata.host === preset.host}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-[12.5px] transition",
                          metadata.host === preset.host
                            ? "border-primary bg-primary-soft text-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {technicalFields.map(renderField)}
                {credentialFields.map(renderField)}
                {technicalFields.length + credentialFields.length === 0 && (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Este provedor não exige credenciais externas.
                  </p>
                )}
              </div>
            </section>
          )}

          {step === 2 && (
            <section>
              <h3 className="text-sm font-bold">Remetente</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Defina apenas identificadores administrativos e neutros.
              </p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {senderConfigurationFields.map(renderField)}
                {senderConfigurationFields.length === 0 && (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    O remetente é definido automaticamente para este canal.
                  </p>
                )}
              </div>
            </section>
          )}

          {step === 3 && (
            <section>
              <h3 className="text-sm font-bold">Preferências do canal</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Preferências e solicitações de não recebimento continuam sendo
                validadas antes de cada envio.
              </p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                {preferenceConfigurationFields.map(renderField)}
                {preferenceConfigurationFields.length === 0 && (
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Não há preferências adicionais para este provedor.
                  </p>
                )}
              </div>
            </section>
          )}

          {step === 4 && (
            <section>
              <h3 className="text-sm font-bold">Teste da integração</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Primeiro valide a conexão. Depois envie uma mensagem controlada
                para seu próprio contato ou um destino informado.
              </p>
              <div className="mt-5 rounded-xl border border-border bg-secondary/30 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold">Estado atual</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {
                        communicationConnectionStatusLabel[
                          currentChannel.connection_status
                        ]
                      }
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleTestConnection}
                    disabled={pending}
                  >
                    {testConnection.isPending ? (
                      <Loader2
                        className="mr-2 h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <FlaskConical
                        className="mr-2 h-4 w-4"
                        aria-hidden="true"
                      />
                    )}
                    Testar conexão
                  </Button>
                </div>
              </div>
              <p className="mt-5 text-xs text-muted-foreground">
                A mensagem de teste vai para{" "}
                <b className="text-foreground">
                  {testDestinationLabel(currentChannel.channel)}
                </b>
                . Por segurança, o teste nunca é enviado a outras pessoas.
              </p>
              <Button
                type="button"
                className="mt-4"
                onClick={handleSendTest}
                disabled={pending}
              >
                {sendTest.isPending ? (
                  <Loader2
                    className="mr-2 h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Send className="mr-2 h-4 w-4" aria-hidden="true" />
                )}
                Enviar mensagem de teste
              </Button>
              {manualTestUrl && (
                <a
                  href={manualTestUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 flex items-center gap-2 rounded-xl border border-success/20 bg-success/10 p-4 text-xs font-bold text-success"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Abrir WhatsApp para concluir o teste manual
                </a>
              )}
              {currentChannel.last_error && (
                <div
                  className="mt-5 rounded-xl border border-danger/20 bg-danger/5 p-4 text-xs text-danger"
                  role="alert"
                >
                  <AlertTriangle
                    className="mr-2 inline h-4 w-4"
                    aria-hidden="true"
                  />
                  {getPublicIntegrationError(currentChannel.last_error)}
                </div>
              )}
            </section>
          )}

          {step === 5 && (
            <section>
              <h3 className="text-sm font-bold">Ativação</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                Somente configurações validadas podem ser ativadas.
              </p>
              <div className="mt-5 grid gap-3 rounded-xl border border-border bg-secondary/30 p-5 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Provedor</span>
                  <b>{provider?.label || "Não selecionado"}</b>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Configuração</span>
                  <b>
                    {
                      communicationConnectionStatusLabel[
                        currentChannel.connection_status
                      ]
                    }
                  </b>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Operação</span>
                  <b>{currentChannel.is_active ? "Ativo" : "Inativo"}</b>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Última validação</span>
                  <b>
                    {currentChannel.last_validated_at
                      ? new Date(
                          currentChannel.last_validated_at,
                        ).toLocaleString("pt-BR")
                      : "Ainda não validado"}
                  </b>
                </div>
              </div>
              <Button
                type="button"
                className="mt-5"
                onClick={handleToggle}
                disabled={
                  pending ||
                  (!currentChannel.is_active &&
                    currentChannel.connection_status !== "configured")
                }
              >
                <Power className="mr-2 h-4 w-4" aria-hidden="true" />
                {currentChannel.is_active ? "Desativar canal" : "Ativar canal"}
              </Button>
            </section>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 sm:px-7">
          <div>
            {!['in_app', 'whatsapp_manual'].includes(currentChannel.channel) && (
              <Button
                type="button"
                variant="destructive"
                onClick={handleRemove}
                disabled={pending}
              >
                <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                Remover configuração
              </Button>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => save(true)}
              disabled={pending}
            >
              <Save className="mr-2 h-4 w-4" aria-hidden="true" />
              Salvar rascunho
            </Button>
            {step > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((current) => current - 1)}
                disabled={pending}
              >
                <ChevronLeft className="mr-2 h-4 w-4" aria-hidden="true" />
                Voltar
              </Button>
            )}
            {step < steps.length - 1 ? (
              <Button
                type="button"
                onClick={() => setStep((current) => current + 1)}
                disabled={pending}
              >
                Continuar
                <ChevronRight className="ml-2 h-4 w-4" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => save(false)}
                disabled={pending}
              >
                {updateChannel.isPending ? (
                  <Loader2
                    className="mr-2 h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Save className="mr-2 h-4 w-4" aria-hidden="true" />
                )}
                Salvar
              </Button>
            )}
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function SetupGuide({ providerId }: { providerId: string }) {
  const guide = providerSetupGuide(providerId);
  if (!guide) return null;
  return (
    <div className="mt-5 rounded-2xl border border-border p-4">
      <p className="text-xs font-semibold">Passo a passo</p>
      <p className="mt-1 text-xs text-muted-foreground">{guide.needs}</p>
      <ol className="mt-3 grid gap-3">
        {guide.steps.map((item, index) => (
          <li key={item.title} className="flex gap-3 text-xs">
            <span className="grid size-5 shrink-0 place-items-center rounded-md border border-border bg-secondary/60 text-xs">{index + 1}</span>
            <span>
              <b className="block text-foreground">{item.title}</b>
              <span className="text-muted-foreground">{item.detail}</span>
              {item.link && (
                <a href={item.link.href} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline">
                  {item.link.label}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </span>
          </li>
        ))}
      </ol>
      {guide.caveats?.map((caveat) => (
        <p key={caveat} className="mt-3 rounded-xl bg-warning-soft px-3 py-2 text-xs text-warning">{caveat}</p>
      ))}
    </div>
  );
}
