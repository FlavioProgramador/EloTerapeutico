import { api } from "@/lib/api";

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
  provider: string | null;
  tasks: AssistantTask[];
  /** Dados do consultório que esta pessoa pode deixar a Lia consultar. */
  sources?: Array<{ key: string; label: string }>;
}

export interface AssistantMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AssistantReply {
  reply: string;
  redactions: number;
  task: string;
}

export async function getAssistantStatus(): Promise<AssistantStatus> {
  const response = await api.get<AssistantStatus>("assistant/status/");
  return response.data;
}

export async function askAssistant(payload: {
  task: string;
  messages: AssistantMessage[];
}): Promise<AssistantReply> {
  const response = await api.post<AssistantReply>("assistant/chat/", payload, {
    // Modelos gratuitos podem levar alguns segundos para responder.
    timeout: 60_000,
  });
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
  messages: Array<AssistantMessage & { created_at: string }>;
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
