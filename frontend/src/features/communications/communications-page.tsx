"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Eye,
  FileText,
  FlaskConical,
  Loader2,
  MessageSquare,
  Plus,
  Power,
  Search,
  Send,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getPublicIntegrationError } from "@/lib/errors/public-error";
import { maskEmail, maskPhone } from "@/lib/privacy/masks";
import { cn } from "@/lib/utils";
import { ChannelConfigurationModal } from "./channel-configuration-modal";
import {
  communicationChannelLabel as channelLabel,
  communicationConnectionStatusLabel,
  communicationStatusLabel as statusLabel,
} from "./communications.utils";
import {
  useCommunicationAutomations,
  useCommunicationChannels,
  useCommunicationDashboard,
  useCommunications,
  useCommunicationTemplates,
  useTestCommunicationChannelConnection,
  useToggleCommunicationAutomation,
  useToggleCommunicationChannel,
} from "./use-communications";
import { CommunicationDrawer } from "./communication-drawer";
import {
  channelIcon,
  formatDate,
  statusBar,
  statusTone,
} from "./communications-ui";
import { NewCommunicationModal } from "./new-communication-modal";
import type {
  ChannelConnectionStatus,
  CommunicationChannelConfig,
} from "./types";

type Tab = "overview" | "history" | "templates" | "automations" | "channels";

function channelStatusTone(status: ChannelConnectionStatus) {
  if (status === "configured")
    return "border-success/20 bg-success/10 text-success";
  if (status === "error" || status === "unavailable")
    return "border-danger/20 bg-danger/10 text-danger";
  if (status === "validating")
    return "border-primary/20 bg-primary/10 text-primary";
  return "border-warning/20 bg-warning/10 text-warning";
}

function readableProvider(config: CommunicationChannelConfig) {
  return (
    config.available_providers.find(
      (provider) => provider.id === config.provider,
    )?.label ||
    config.provider ||
    "Selecione um provedor"
  );
}

function maskRecipient(value?: string | null) {
  if (!value) return "Destino protegido";
  return value.includes("@") ? maskEmail(value) : maskPhone(value);
}

export function CommunicationsPage() {
  const [tab, setTab] = useState<Tab>("overview");
  const [period, setPeriod] = useState("30");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedChannel, setSelectedChannel] =
    useState<CommunicationChannelConfig | null>(null);
  const dashboard = useCommunicationDashboard(period);
  const communications = useCommunications({
    search,
    status,
    channel,
    page_size: 50,
  });
  const templates = useCommunicationTemplates();
  const automations = useCommunicationAutomations();
  const channels = useCommunicationChannels();
  const toggleAutomation = useToggleCommunicationAutomation();
  const testChannel = useTestCommunicationChannelConnection();
  const toggleChannel = useToggleCommunicationChannel();
  const maxChannel = useMemo(
    () =>
      Math.max(
        1,
        ...(dashboard.data?.by_channel.map((item) => item.total) ?? [1]),
      ),
    [dashboard.data],
  );
  const maxStatus = useMemo(
    () => Math.max(1, ...(dashboard.data?.by_status.map((item) => item.total) ?? [1])),
    [dashboard.data],
  );
  const tabs: Array<[Tab, string]> = [
    ["overview", "Visão geral"],
    ["history", "Histórico"],
    ["templates", "Modelos"],
    ["automations", "Automações"],
    ["channels", "Canais"],
  ];

  async function quickTest(config: CommunicationChannelConfig) {
    try {
      await testChannel.mutateAsync(config.channel);
      toast.success(`${channelLabel[config.channel]} validado com sucesso.`);
    } catch {
      toast.error(
        "Não foi possível validar o canal. Abra Configurar para revisar os campos.",
      );
    }
  }

  async function quickToggle(config: CommunicationChannelConfig) {
    try {
      await toggleChannel.mutateAsync({
        channel: config.channel,
        active: !config.is_active,
      });
      toast.success(config.is_active ? "Canal desativado." : "Canal ativado.");
    } catch {
      toast.error("Teste a configuração com sucesso antes de ativar o canal.");
    }
  }

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-5">
      <div className="contents">
        <PageHeader
          title="Comunicações"
          description="Lembretes, confirmações e mensagens enviadas aos pacientes."
          actions={
            <Button onClick={() => setNewOpen(true)} leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}>
              Nova comunicação
            </Button>
          }
        />

        <SegmentedTabs
          ariaLabel="Seções de comunicações"
          value={tab}
          onChange={setTab}
          items={tabs.map(([value, label]) => ({ id: value, label }))}
        />

        {tab === "overview" && (
          <section className="grid gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px] text-muted-foreground">Indicadores do período</p>
              <SegmentedTabs
                ariaLabel="Período dos indicadores"
                variant="filter"
                size="sm"
                value={period}
                onChange={setPeriod}
                items={[
                  { id: "7", label: "7 dias" },
                  { id: "30", label: "30 dias" },
                  { id: "90", label: "90 dias" },
                ]}
              />
            </div>
            {dashboard.isLoading && (
              <div className="flex min-h-56 items-center justify-center text-sm text-muted-foreground">
                <Loader2
                  className="mr-2 h-5 w-5 animate-spin"
                  aria-hidden="true"
                />
                Carregando indicadores...
              </div>
            )}
            {dashboard.isError && (
              <div
                className="rounded-xl border border-danger/20 bg-danger/5 p-5 text-sm text-danger"
                role="alert"
              >
                Não foi possível carregar os indicadores.
              </div>
            )}
            {dashboard.data && (
              <>
                <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_14px_30px_-26px_rgba(0,0,0,0.5)]">
                  <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
                    <div>
                      <h2 className="text-sm font-semibold">Do envio à entrega</h2>
                      <p className="text-xs text-muted-foreground">Últimos {period} dias</p>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-xs font-medium",
                        dashboard.data.metrics.success_rate >= 90
                          ? "bg-success-soft text-success"
                          : dashboard.data.metrics.total
                            ? "bg-warning-soft text-warning"
                            : "bg-secondary text-muted-foreground",
                      )}
                    >
                      Taxa de sucesso {dashboard.data.metrics.success_rate}%
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-y-4 px-5 pb-5 pt-4 md:grid-cols-4">
                    {[
                      { label: "Criadas", value: dashboard.data.metrics.total, color: "bg-info", icon: Send },
                      { label: "Agendadas", value: dashboard.data.metrics.scheduled, color: "bg-info/60", icon: CalendarClock },
                      { label: "Entregues", value: dashboard.data.metrics.delivered, color: "bg-success", icon: CheckCircle2 },
                      { label: "Falhas", value: dashboard.data.metrics.failed, color: "bg-danger", icon: AlertTriangle },
                    ].map((item, index) => (
                      <div key={item.label} className={cn("px-0 md:px-4", index > 0 && "md:border-l md:border-border", index % 2 === 1 && "border-l border-border pl-4 md:pl-4")}>
                        <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <item.icon className="h-3.5 w-3.5" aria-hidden="true" />
                          {item.label}
                        </dt>
                        <dd className="mt-1.5 text-2xl font-medium tabular-nums tracking-[-0.02em]">{item.value}</dd>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                          <span
                            className={cn("block h-full rounded-full", item.color)}
                            style={{
                              width: `${dashboard.data.metrics.total ? Math.min(100, (item.value / dashboard.data.metrics.total) * 100) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </dl>
                </section>
                <div className="grid gap-4 lg:grid-cols-2">
                  <Card>
                    <CardContent className="p-5">
                      <h2 className="text-sm font-semibold">Por canal</h2>
                      <p className="text-xs text-muted-foreground">Mensagens criadas no período</p>
                      <div className="mt-4 grid gap-3.5">
                        {dashboard.data.by_channel.length === 0 && (
                          <p className="text-xs text-muted-foreground">
                            Nenhuma comunicação registrada neste período.
                          </p>
                        )}
                        {dashboard.data.by_channel.map((item) => (
                          <div key={item.channel}>
                            <div className="mb-1.5 flex justify-between text-[13px]">
                              <span>{channelLabel[item.channel]}</span>
                              <b className="font-mono text-xs font-normal text-muted-foreground">{item.total}</b>
                            </div>
                            <div className="h-2 rounded-full bg-secondary">
                              <div
                                className="h-2 origin-left rounded-full bg-info motion-safe:animate-[grow-x_0.8s_cubic-bezier(.2,.8,.2,1)_both]"
                                style={{
                                  width: `${Math.max(6, (item.total / maxChannel) * 100)}%`,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="p-5">
                      <h2 className="text-sm font-semibold">Status da operação</h2>
                      <p className="text-xs text-muted-foreground">Onde cada mensagem está agora</p>
                      <ul className="mt-4 grid gap-2.5">
                        {dashboard.data.by_status.length === 0 && (
                          <li className="text-xs text-muted-foreground">
                            Nenhuma comunicação registrada neste período.
                          </li>
                        )}
                        {dashboard.data.by_status.map((item) => (
                          <li key={item.status} className="text-[13px]">
                            <div className="flex justify-between">
                              <span>{statusLabel[item.status]}</span>
                              <b className="font-mono text-xs font-normal text-muted-foreground">{item.total}</b>
                            </div>
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                              <span
                                className={cn("block h-full rounded-full", statusBar(item.status))}
                                style={{ width: `${Math.max(6, (item.total / maxStatus) * 100)}%` }}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                </div>
              </>
            )}
          </section>
        )}

        {tab === "history" && (
          <section className="grid gap-4">
            <div className="grid gap-3 rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] p-4 md:grid-cols-[1fr_180px_180px]">
              <label className="relative">
                <span className="sr-only">Buscar comunicações</span>
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Buscar paciente, assunto ou origem"
                  className="h-10 w-full rounded-full border border-border bg-card pl-10 pr-4 text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15"
                />
              </label>
              <label>
                <span className="sr-only">Filtrar por canal</span>
                <select
                  value={channel}
                  onChange={(event) => setChannel(event.target.value)}
                  className="h-10 w-full rounded-full border border-border bg-card px-4 text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15"
                >
                  <option value="">Todos os canais</option>
                  {Object.entries(channelLabel).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Filtrar por situação</span>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className="h-10 w-full rounded-full border border-border bg-card px-4 text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15"
                >
                  <option value="">Todos os status</option>
                  {Object.entries(statusLabel).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)]">
              {communications.isLoading && (
                <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
                  <Loader2
                    className="mr-2 h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  Carregando histórico...
                </div>
              )}
              {communications.isError && (
                <div className="p-6 text-sm text-danger" role="alert">
                  Não foi possível carregar o histórico.
                </div>
              )}
              {communications.data?.results.length === 0 && (
                <div className="grid min-h-64 place-items-center">
                  <EmptyState
                    icon={<MessageSquare className="h-6 w-6" />}
                    title="Nenhuma comunicação encontrada"
                    description="As mensagens, lembretes e notificações aparecerão aqui."
                  />
                </div>
              )}
              {!!communications.data?.results.length && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-xs">
                    <thead className="border-b border-border bg-secondary/40 text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Paciente</th>
                        <th className="px-4 py-3">Canal</th>
                        <th className="px-4 py-3">Assunto</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Data</th>
                        <th className="px-4 py-3">Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {communications.data.results.map((item) => {
                        const Icon = channelIcon(item.channel);
                        return (
                          <tr
                            key={item.public_id}
                            className="border-b border-border/70 last:border-0"
                          >
                            <td className="px-4 py-4 font-semibold">
                              {item.patient_name || "Sistema"}
                              <p className="mt-1 text-xs font-normal text-muted-foreground">
                                {maskRecipient(item.recipient)}
                              </p>
                            </td>
                            <td className="px-4 py-4">
                              <span className="inline-flex items-center gap-2">
                                <Icon
                                  className="h-4 w-4 text-primary"
                                  aria-hidden="true"
                                />
                                {channelLabel[item.channel]}
                              </span>
                            </td>
                            <td className="max-w-xs truncate px-4 py-4">
                              {item.subject || "Sem assunto"}
                            </td>
                            <td className="px-4 py-4">
                              <span
                                className={cn(
                                  "rounded-full border px-2.5 py-1 text-xs font-bold",
                                  statusTone(item.status),
                                )}
                              >
                                {statusLabel[item.status]}
                              </span>
                            </td>
                            <td className="px-4 py-4 text-muted-foreground">
                              {formatDate(item.scheduled_at || item.created_at)}
                            </td>
                            <td className="px-4 py-4">
                              <button
                                type="button"
                                onClick={() => setSelectedId(item.public_id)}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-semibold text-primary hover:bg-primary/10"
                              >
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                Detalhes
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {tab === "templates" && (
          <section className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {templates.isLoading && (
              <p className="text-sm text-muted-foreground">
                Carregando templates...
              </p>
            )}
            {templates.data?.map((template) => (
              <Card key={template.id}>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <span className="grid h-10 w-10 place-items-center rounded-xl border border-border bg-secondary text-foreground">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="rounded-full border border-border px-2 py-1 text-xs">
                      {template.is_system_template ? "Sistema" : "Personalizado"}
                    </span>
                  </div>
                  <h2 className="mt-4 text-[15px] font-medium">{template.name}</h2>
                  <p className="mt-2 line-clamp-3 text-xs text-muted-foreground">
                    {template.body_template}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-1">
                    {template.allowed_variables.slice(0, 4).map((variable) => (
                      <span
                        key={variable}
                        className="rounded bg-secondary px-2 py-1 text-xs text-muted-foreground"
                      >{`{{${variable}}}`}</span>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </section>
        )}

        {tab === "automations" && (
          <section className="mt-6 grid gap-3">
            {automations.isLoading &&
              [0, 1, 2].map((item) => (
                <div key={item} className="h-[88px] animate-pulse rounded-2xl bg-secondary" />
              ))}
            {automations.isError && (
              <div className="rounded-2xl border border-danger/20 bg-danger-soft p-5 text-sm text-danger">
                Não foi possível carregar as automações.{" "}
                <button
                  type="button"
                  onClick={() => automations.refetch()}
                  className="font-medium underline underline-offset-2"
                >
                  Tentar de novo
                </button>
              </div>
            )}
            {automations.isSuccess && automations.data.length === 0 && (
              <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
                <Clock3 className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
                <h2 className="mt-3 text-[15px] font-medium">Nenhuma automação ainda</h2>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  As automações enviam lembretes e avisos sozinhas, a partir da agenda, dos
                  formulários e do financeiro.
                </p>
              </div>
            )}
            {automations.isSuccess && automations.data.length > 0 && (
              <p className="text-sm text-muted-foreground">
                Sugestões prontas do Elo. Todas começam desativadas: revise o canal e o
                modelo e ative as que fizerem sentido para o seu consultório.
              </p>
            )}
            {automations.data?.map((automation) => (
              <div
                key={automation.id}
                className="flex flex-col gap-4 rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] p-5 md:flex-row md:items-center md:justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-8 place-items-center rounded-[10px]",
                        automation.event_type.startsWith("financial")
                          ? "bg-warning-soft text-warning"
                          : automation.event_type.startsWith("appointment")
                            ? "bg-info-soft text-info"
                            : "bg-success-soft text-success",
                      )}
                    >
                      <Clock3 className="h-4 w-4" />
                    </span>
                    <h2 className="text-[15px] font-medium">{automation.name}</h2>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {automationEventLabel(automation.event_type)} ·{" "}
                    {automationTiming(automation)} · {channelLabel[automation.channel] ?? automation.channel}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Modelo: {automation.template_name}
                    {automation.failures > 0 && (
                      <span className="text-danger"> · {automation.failures} falha(s)</span>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={toggleAutomation.isPending}
                  onClick={async () => {
                    try {
                      await toggleAutomation.mutateAsync({
                        id: automation.id,
                        active: !automation.is_active,
                      });
                      toast.success(
                        automation.is_active
                          ? "Automação desativada."
                          : "Automação ativada.",
                      );
                    } catch {
                      toast.error(
                        "Revise o canal e o modelo antes de ativar.",
                      );
                    }
                  }}
                  role="switch"
                  aria-checked={automation.is_active}
                  aria-label={`${automation.is_active ? "Desativar" : "Ativar"} ${automation.name}`}
                  className="inline-flex shrink-0 items-center gap-2.5 self-start text-xs text-muted-foreground disabled:opacity-60 md:self-center"
                >
                  <span className="w-[66px] text-right">{automation.is_active ? "Ativa" : "Desativada"}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative h-[22px] w-[38px] rounded-full transition-colors",
                      automation.is_active ? "bg-success" : "bg-border-strong",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-[3px] size-4 rounded-full bg-white shadow transition-[left]",
                        automation.is_active ? "left-[19px]" : "left-[3px]",
                      )}
                    />
                  </span>
                </button>
              </div>
            ))}
          </section>
        )}

        {tab === "channels" && (
          <section className="grid gap-4">
            {channels.isLoading && (
              <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
                <Loader2
                  className="mr-2 h-5 w-5 animate-spin"
                  aria-hidden="true"
                />
                Carregando canais...
              </div>
            )}
            {channels.isError && (
              <div
                className="rounded-xl border border-danger/20 bg-danger/5 p-5 text-sm text-danger"
                role="alert"
              >
                Não foi possível carregar os canais.
              </div>
            )}
            {channels.data?.length === 0 && (
              <div className="grid min-h-64 place-items-center">
                <EmptyState
                  icon={<Settings2 className="h-6 w-6" />}
                  title="Nenhum canal disponível"
                  description="Atualize a página ou verifique sua permissão de acesso."
                />
              </div>
            )}
            {!!channels.data?.length && (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {channels.data.map((item) => {
                  const Icon = channelIcon(item.channel);
                  return (
                    <Card key={item.channel} className="overflow-hidden">
                      <CardContent className="p-0">
                        <div className="p-5">
                          <div className="flex items-start justify-between gap-3">
                            <span className="grid h-11 w-11 place-items-center rounded-xl border border-border bg-secondary text-foreground">
                              <Icon className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <span
                              className={cn(
                                "rounded-full border px-2.5 py-1 text-xs font-bold",
                                channelStatusTone(item.connection_status),
                              )}
                            >
                              {
                                communicationConnectionStatusLabel[
                                  item.connection_status
                                ]
                              }
                            </span>
                          </div>
                          <h2 className="mt-4 text-[15px] font-medium">
                            {channelLabel[item.channel]}
                          </h2>
                          <p className="mt-2 text-xs text-muted-foreground">
                            Provedor:{" "}
                            <span className="font-semibold text-foreground">
                              {readableProvider(item)}
                            </span>
                          </p>
                          <div className="mt-4 grid gap-2 rounded-xl border border-border bg-secondary/30 p-3 text-xs">
                            <div className="flex justify-between gap-3">
                              <span className="text-muted-foreground">
                                Operação
                              </span>
                              <b
                                className={
                                  item.is_active
                                    ? "text-success"
                                    : "text-muted-foreground"
                                }
                              >
                                {item.is_active ? "Ativo" : "Inativo"}
                              </b>
                            </div>
                            <div className="flex justify-between gap-3">
                              <span className="text-muted-foreground">
                                Última verificação
                              </span>
                              <b>
                                {item.last_tested_at
                                  ? formatDate(item.last_tested_at)
                                  : "Não realizada"}
                              </b>
                            </div>
                            {item.last_error && (
                              <div
                                className="border-t border-border pt-2 text-danger"
                                role="alert"
                              >
                                <AlertTriangle
                                  className="mr-1 inline h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                {getPublicIntegrationError(item.last_error)}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 border-t border-border bg-secondary/20 p-4">
                          <Button
                            variant="outline"
                            onClick={() => setSelectedChannel(item)}
                          >
                            <Settings2
                              className="mr-2 h-4 w-4"
                              aria-hidden="true"
                            />
                            Configurar
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => quickTest(item)}
                            disabled={
                              testChannel.isPending ||
                              item.connection_status === "not_configured" ||
                              item.connection_status === "incomplete"
                            }
                          >
                            <FlaskConical
                              className="mr-2 h-4 w-4"
                              aria-hidden="true"
                            />
                            Testar
                          </Button>
                          <Button
                            className="col-span-2"
                            variant={item.is_active ? "outline" : "primary"}
                            onClick={() => quickToggle(item)}
                            disabled={
                              toggleChannel.isPending ||
                              (!item.is_active &&
                                item.connection_status !== "configured")
                            }
                          >
                            <Power
                              className="mr-2 h-4 w-4"
                              aria-hidden="true"
                            />
                            {item.is_active
                              ? "Desativar canal"
                              : "Ativar canal"}
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
      {newOpen && <NewCommunicationModal onClose={() => setNewOpen(false)} />}
      {selectedId && (
        <CommunicationDrawer
          id={selectedId}
          onClose={() => setSelectedId(null)}
        />
      )}
      {selectedChannel && (
        <ChannelConfigurationModal
          channel={selectedChannel}
          onClose={() => setSelectedChannel(null)}
        />
      )}
    </div>
  );
}

const AUTOMATION_EVENTS: Record<string, string> = {
  "appointment.created": "Ao marcar uma consulta",
  "appointment.reminder_due": "Antes da consulta",
  "appointment.rescheduled": "Ao remarcar",
  "appointment.canceled": "Ao cancelar",
  "form.assigned": "Ao enviar um formulário",
  "form.due_soon": "Formulário perto do prazo",
  "document.available": "Documento disponível",
  "document.signature_requested": "Pedido de assinatura",
  "financial.payment_due_soon": "Pagamento perto do vencimento",
  "financial.payment_overdue": "Pagamento vencido",
  "financial.payment_confirmed": "Pagamento confirmado",
  "financial.package_ending": "Pacote de sessões no fim",
};

const DELAY_UNITS: Record<string, [string, string]> = {
  minutes: ["minuto", "minutos"],
  hours: ["hora", "horas"],
  days: ["dia", "dias"],
};


function automationEventLabel(eventType: string) {
  return AUTOMATION_EVENTS[eventType] ?? eventType;
}


function automationTiming(automation: {
  delay_value: number;
  delay_unit: string;
  send_before_event?: boolean;
}) {
  if (!automation.delay_value) return "na hora";
  const [one, many] = DELAY_UNITS[automation.delay_unit] ?? [automation.delay_unit, automation.delay_unit];
  const amount = `${automation.delay_value} ${automation.delay_value === 1 ? one : many}`;
  return automation.send_before_event ? `${amount} antes` : `${amount} depois`;
}
