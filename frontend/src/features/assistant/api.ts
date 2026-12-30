import { getStoredOrganizationId } from "@/features/organizations/storage";
import { api } from "@/lib/api";
import { getCsrfToken } from "@/lib/auth-session";

export interface AssistantTask {
  key: string;
  title: string;
  description: string;
  placeholder: string;
}

export interface AssistantStatus {
  name: string;
  configured: boolean;
  allowed: boolean;
  /** O cargo nesta clínica inclui a Lia (o plano é outra coisa). */
  role_allowed?: boolean;
  provider: string | null;
  tasks: AssistantTask[];
  /** Dados do consultório que esta pessoa pode deixar a Lia consultar. */
  sources?: Array<{ key: string; label: string }>;
  /** Resposta em tempo real ligada no servidor. */
  streaming?: boolean;
  /** Consultas sob demanda e ações com confirmação ligadas. */
  tools?: boolean;
}

export interface AssistantMessage {
  role: "user" | "assistant";
  content: string;
}

export async function getAssistantStatus(): Promise<AssistantStatus> {
  const response = await api.get<AssistantStatus>("assistant/status/");
  return response.data;
}

export interface AssistantConversationSummary {
  id: string;
  title: string;
  task: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
  preview?: string;
}

export interface AssistantConversationDetail extends AssistantConversationSummary {
  messages: Array<AssistantMessage & { id?: number; created_at: string; actions?: AssistantAction[] }>;
}

export interface AssistantSendResult {
  conversation: AssistantConversationSummary;
  reply: string;
  redactions: number;
  task: string;
  sources: string[];
}

/** Envia uma mensagem e salva a conversa no histórico (criptografado). */
export async function sendAssistantMessage(payload: {
  task: string;
  message: string;
  conversation_id?: string | null;
  sources: string[];
  screen?: string;
}): Promise<AssistantSendResult> {
  const response = await api.post<AssistantSendResult>("assistant/chat/", payload, {
    timeout: 60_000,
  });
  return response.data;
}

export async function listAssistantConversations(query = ""): Promise<AssistantConversationSummary[]> {
  const response = await api.get<AssistantConversationSummary[]>("assistant/conversations/", {
    params: query ? { q: query } : undefined,
  });
  return response.data;
}

export async function getAssistantConversation(id: string): Promise<AssistantConversationDetail> {
  const response = await api.get<AssistantConversationDetail>(`assistant/conversations/${id}/`);
  return response.data;
}

export async function renameAssistantConversation(id: string, title: string) {
  await api.patch(`assistant/conversations/${id}/`, { title });
}

export async function deleteAssistantConversation(id: string) {
  await api.delete(`assistant/conversations/${id}/`);
}

// --- ações, resposta em tempo real e resumo do dia -----------------------

export type AssistantActionKind =
  | "agendar"
  | "remarcar"
  | "cancelar"
  | "cobrar"
  | "mensagem"
  | "documento"
  | "formulario"
  | "lembrete_formulario"
  | "criar_formulario"
  | "enviar_documento"
  | "criar_modelo_documento"
  | "desfecho"
  | "bloquear"
  | "cobrar_sessoes"
  | "receber";
export type AssistantActionStatus = "proposed" | "done" | "dismissed" | "failed";

/** Proposta da Lia. Nada foi feito: a tela executa pela rota de sempre quando
 * o terapeuta confirma. */
export interface AssistantAction {
  id: string;
  kind: AssistantActionKind;
  title: string;
  summary: string[];
  payload: Record<string, unknown>;
  target: number | null;
  status: AssistantActionStatus;
  result?: { id?: number | string; error?: string };
}

export interface AssistantDone extends AssistantSendResult {
  message_id: number;
  actions: AssistantAction[];
}

export type AssistantStreamEvent =
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "reset" }
  | { type: "names"; names: Record<string, string> }
  | ({ type: "done" } & AssistantDone)
  | { type: "error"; detail: string; status: number };

/** Erro no formato que getPublicErrorMessage entende (igual ao do axios). */
function streamError(status: number, data: unknown) {
  return Object.assign(new Error("ASSISTANT_STREAM_FAILED"), { response: { status, data } });
}

async function openStream(body: string, signal?: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    // JSON também: os erros (400, 403, 429) chegam nesse formato.
    Accept: "text/event-stream, application/json",
  };
  const csrfToken = getCsrfToken();
  if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  const organizationId = getStoredOrganizationId();
  if (organizationId) headers["X-Organization-ID"] = organizationId;
  return fetch("/api/backend/assistant/chat/stream/", {
    method: "POST",
    credentials: "include",
    headers,
    body,
    signal,
  });
}

/** Envia a mensagem e entrega cada evento assim que chega. Devolve o final. */
export async function streamAssistantMessage(
  payload: { task: string; message: string; conversation_id?: string | null; sources: string[]; screen?: string },
  onEvent: (event: AssistantStreamEvent) => void,
  signal?: AbortSignal,
): Promise<AssistantDone> {
  const body = JSON.stringify(payload);
  let response = await openStream(body, signal);
  if (response.status === 401) {
    // Sessão expirada: uma chamada pelo cliente comum renova o acesso.
    await getAssistantStatus();
    response = await openStream(body, signal);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok || !contentType.startsWith("text/event-stream") || !response.body) {
    const data = contentType.includes("json") ? await response.json().catch(() => null) : null;
    throw streamError(response.ok ? 502 : response.status, data);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let done: AssistantDone | null = null;
  for (;;) {
    const { value, done: finished } = await reader.read();
    if (finished) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf("\n\n");
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf("\n\n");
      const line = block.split("\n").find((item) => item.startsWith("data: "));
      if (!line) continue;
      const event = JSON.parse(line.slice(6)) as AssistantStreamEvent;
      if (event.type === "error") throw streamError(event.status, { detail: event.detail });
      if (event.type === "done") done = event;
      onEvent(event);
    }
  }
  if (!done) throw streamError(502, { detail: "A resposta foi interrompida. Tente de novo." });
  return done;
}

export async function updateAssistantAction(
  conversationId: string,
  messageId: number,
  actionId: string,
  /** "proposed" guarda o andamento de um cartão de sessões ainda aberto. */
  status: AssistantActionStatus,
  result?: {
    id?: number | string;
    error?: string;
    outcomes?: Record<string, "completed" | "missed">;
    registered?: number[];
  },
) {
  await api.post(`assistant/conversations/${conversationId}/messages/${messageId}/actions/${actionId}/`, {
    status,
    result,
  });
}

/** Sugestão do dia, calculada no servidor sem IA. */
export interface AssistantSuggestion {
  key: string;
  tone: "warning" | "danger" | "info" | "success";
  /** Tela em que a sugestão também aparece ao lado do mascote. */
  screen: string;
  title: string;
  reason: string;
  action: string;
  href: string;
  /** Pergunta pronta para a Lia; nula quando a sugestão só leva à tela. */
  prompt: string | null;
}

export interface AssistantBriefing {
  date: string;
  today: Array<{ id: number; time: string; patient: string; status: string; modality: string; past: boolean }>;
  alerts: AssistantSuggestion[];
}

export async function getAssistantBriefing(): Promise<AssistantBriefing> {
  const response = await api.get<AssistantBriefing>("assistant/briefing/");
  return response.data;
}

export interface AssistantUsageTotals {
  /** Mensagens enviadas (um pedido pode fazer várias chamadas por causa das consultas). */
  requests: number;
  calls: number;
  failures: number;
  rate_limited: number;
  prompt_tokens: number;
  completion_tokens: number;
  /** Chamadas em que o provedor não informou tokens. */
  without_tokens: number;
  avg_ms: number | null;
  /** Custo estimado na moeda de `price.currency`; nulo sem preço configurado. */
  cost: string | null;
}

export interface AssistantUsageFailure {
  at: string;
  status: "failed" | "rate_limited";
  error: string;
  model: string;
  feature: string;
  person?: string;
}

/** Painel de uso. `clinic` só vem para dono e admin. */
export interface AssistantUsageReport {
  days: number;
  provider: { label: string; model: string } | null;
  price: { configured: boolean; currency: string; input_per_mtok: string | null; output_per_mtok: string | null };
  limit: { max: number; period: string; used: number };
  mine: AssistantUsageTotals;
  failures: AssistantUsageFailure[];
  clinic: {
    totals: AssistantUsageTotals;
    people: Array<{ name: string; requests: number; failures: number; tokens: number; cost: string | null }>;
    models: Array<{ model: string; calls: number; failures: number }>;
    by_day: Array<{ date: string; requests: number; failures: number }>;
  } | null;
}

export async function getAssistantUsage(days: number): Promise<AssistantUsageReport> {
  const response = await api.get<AssistantUsageReport>("assistant/usage/", { params: { days } });
  return response.data;
}

/** Resumo da última semana completa (segunda a domingo), sem IA. Cada bloco
 * vem nulo quando a pessoa não tem a permissão correspondente. */
export interface AssistantWeekly {
  week: { start: string; end: string; label: string };
  sessions: {
    completed: number;
    missed: number;
    cancelled: number;
    attendance_rate: number | null;
    previous_completed: number;
    completed_change: number | null;
  } | null;
  finances: {
    received: string;
    received_count: number;
    previous_received: string;
    received_change: number | null;
  } | null;
  patients: { new: number } | null;
  forms: { submitted: number } | null;
  current: { label: string; scheduled: number; unconfirmed: number } | null;
}

export async function getAssistantWeekly(): Promise<AssistantWeekly> {
  const response = await api.get<AssistantWeekly>("assistant/weekly/");
  return response.data;
}
