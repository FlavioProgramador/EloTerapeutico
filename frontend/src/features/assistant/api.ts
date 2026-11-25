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
