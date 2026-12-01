import { sanitizePublicMessage } from "@/lib/errors/sanitize-error";

export type FieldErrors = Record<string, string>;

function firstMessage(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const item of value) {
      const message = firstMessage(item);
      if (message) return message;
    }
    return null;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>)) {
      const message = firstMessage(item);
      if (message) return message;
    }
    return null;
  }
  return sanitizePublicMessage(value);
}

/** Erros de validação do backend por campo ({ error: { details: { campo: [...] } } }). */
export function fieldErrorsFrom(error: unknown): FieldErrors {
  const response = (error as { response?: { data?: unknown } } | null)?.response;
  const data = response?.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== "object") return {};
  const envelope = data.error as Record<string, unknown> | undefined;
  const details = (envelope?.details ?? data) as Record<string, unknown> | null;
  if (!details || typeof details !== "object" || Array.isArray(details)) return {};
  const result: FieldErrors = {};
  for (const [field, value] of Object.entries(details)) {
    if (field === "error") continue;
    const message = firstMessage(value);
    if (message) result[field] = message;
  }
  return result;
}

export function responseStatusOf(error: unknown): number | undefined {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === "number" ? status : undefined;
}
