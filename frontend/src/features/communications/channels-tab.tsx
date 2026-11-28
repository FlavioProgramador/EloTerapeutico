"use client";

import { AlertTriangle, CheckCircle2, CircleDashed, FlaskConical, Loader2, Settings2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { getPublicErrorMessage, getPublicIntegrationError } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";
import { providerSetupGuide } from "./channel-setup-guide";
import { communicationChannelLabel } from "./communications.utils";
import { channelIcon, formatDate } from "./communications-ui";
import { useCommunicationChannels, useTestCommunicationChannelConnection } from "./use-communications";
import type { CommunicationChannel, CommunicationChannelConfig } from "./types";

const CHANNEL_ORDER: CommunicationChannel[] = ["email", "whatsapp_manual", "whatsapp", "sms", "in_app"];

const CHANNEL_PURPOSE: Record<CommunicationChannel, string> = {
  email: "Lembretes, confirmações e links seguros por e-mail.",
  whatsapp_manual: "O Elo prepara a mensagem e você envia pelo seu WhatsApp.",
  whatsapp: "Envio automático pela API oficial da Meta.",
  sms: "Mensagens curtas pela Twilio, cobradas por envio.",
  in_app: "Avisos para você dentro do Elo.",
};

type Health = "connected" | "simulated" | "pending" | "error";

export function channelHealth(config: CommunicationChannelConfig, emailSimulated = false): Health {
  if (config.connection_status === "error" || config.connection_status === "unavailable" || config.last_error) return "error";
  if (config.connection_status === "configured" && config.is_active) {
    // E-mail da plataforma em modo de teste: "conectado", mas nada é entregue.
    if (emailSimulated && config.channel === "email" && config.provider === "django_email") return "simulated";
    return "connected";
  }
  return "pending";
}

const HEALTH: Record<Health, { label: string; tone: string; Icon: typeof CheckCircle2 }> = {
  connected: { label: "Conectado", tone: "bg-success-soft text-success", Icon: CheckCircle2 },
  simulated: { label: "Modo de teste", tone: "bg-info-soft text-info", Icon: FlaskConical },
  pending: { label: "Pendente", tone: "bg-warning-soft text-warning", Icon: CircleDashed },
  error: { label: "Com erro", tone: "bg-danger-soft text-danger", Icon: AlertTriangle },
};

function pendingReason(config: CommunicationChannelConfig) {
  if (config.connection_status === "not_configured") return "Ainda não configurado.";
  if (config.connection_status === "incomplete") {
    // Salvar não valida: com tudo preenchido, falta só testar a conexão.
    return config.configuration_complete
      ? "Dados preenchidos. Clique em Testar para validar a conexão."
      : "Faltam dados obrigatórios.";
  }
  if (config.connection_status === "configured" && !config.is_active) return "Configurado, mas desligado. Ative em Configurar.";
  return "Aguardando validação.";
}

export function ChannelsTab({
  onConfigure,
  emailSimulated = false,
}: {
  onConfigure: (config: CommunicationChannelConfig) => void;
  emailSimulated?: boolean;
}) {
  const channels = useCommunicationChannels();
  const testChannel = useTestCommunicationChannelConnection();

  async function quickTest(config: CommunicationChannelConfig) {
    try {
      await testChannel.mutateAsync(config.channel);
      toast.success(`${communicationChannelLabel[config.channel]}: conexão validada.`);
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível validar o canal. Abra Configurar para revisar."));
    }
  }

  if (channels.isLoading) {
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Carregando canais">
        {[0, 1, 2, 3, 4].map((item) => <div key={item} className="h-60 animate-pulse rounded-2xl bg-secondary" />)}
      </div>
    );
  }
  if (channels.isError) {
    return (
      <div role="alert" className="rounded-2xl border border-danger/20 bg-danger-soft p-5 text-sm text-danger">
        Não foi possível carregar os canais.{" "}
        <button type="button" onClick={() => channels.refetch()} className="font-medium underline underline-offset-2">Tentar de novo</button>
      </div>
    );
  }
  const items = [...(channels.data ?? [])].sort((a, b) => CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel));
  if (items.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center text-sm text-muted-foreground">
        Nenhum canal disponível. Atualize a página ou verifique sua permissão de acesso.
      </div>
    );
  }

  const connected = items.filter((item) => channelHealth(item, emailSimulated) === "connected").length;

  return (
    <section className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        {connected} de {items.length} canais prontos para enviar. Automações só usam canais conectados.
      </p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {items.map((item) => {
          const Icon = channelIcon(item.channel);
          const health = channelHealth(item, emailSimulated);
          const { label, tone, Icon: HealthIcon } = HEALTH[health];
          const provider = item.available_providers.find((p) => p.id === item.provider);
          const guide = providerSetupGuide(item.provider || item.available_providers[0]?.id || "");
          const testing = testChannel.isPending && testChannel.variables === item.channel;
          const canTest = item.connection_status !== "not_configured" && item.configuration_complete;
          return (
            <article key={item.channel} className="flex flex-col rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
              <div className="flex-1 p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid size-10 place-items-center rounded-xl border border-border bg-secondary">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", tone)}>
                    <HealthIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    {label}
                  </span>
                </div>
                <h2 className="mt-4 text-[15px] font-medium">{communicationChannelLabel[item.channel]}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{CHANNEL_PURPOSE[item.channel]}</p>
                <dl className="mt-4 grid gap-1.5 text-xs">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Provedor</dt>
                    <dd className="text-right">{provider?.label ?? "Não escolhido"}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">Último teste</dt>
                    <dd>{item.last_tested_at ? formatDate(item.last_tested_at) : "Nunca testado"}</dd>
                  </div>
                </dl>
                {health === "error" && item.last_error && (
                  <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
                    {getPublicIntegrationError(item.last_error)}
                  </p>
                )}
                {health === "pending" && (
                  <p className="mt-3 rounded-xl bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                    {pendingReason(item)}
                    {guide && !/^nada/i.test(guide.needs) ? ` Precisa de: ${guide.needs}` : ""}
                  </p>
                )}
                {health === "simulated" && (
                  <p className="mt-3 rounded-xl bg-info-soft/70 px-3 py-2 text-xs text-info">
                    Os e-mails só aparecem no terminal do servidor. Para entregar de verdade, configure um SMTP
                    próprio em Configurar.
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-border p-3">
                <Button variant="outline" size="sm" onClick={() => onConfigure(item)} leftIcon={<Settings2 className="h-3.5 w-3.5" aria-hidden="true" />}>
                  Configurar
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canTest || testChannel.isPending}
                  title={canTest ? undefined : "Configure o canal antes de testar"}
                  onClick={() => quickTest(item)}
                  leftIcon={testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Testar
                </Button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
