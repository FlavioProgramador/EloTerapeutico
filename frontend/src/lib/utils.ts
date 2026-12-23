import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

import { getPublicErrorMessage } from "./errors/public-error.ts";

/**
 * cn – Mescla classes CSS condicionalmente e resolve conflitos Tailwind.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Formata um valor monetário em BRL.
 */
export function formatCurrency(value: string | number): string {
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (isNaN(num)) return "R$ 0,00";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(num);
}

/**
 * Formata uma data ISO em formato brasileiro.
 */
export function formatDate(
  date: string | Date,
  options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  },
): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", options).format(d);
}

/**
 * Formata hora no padrão HH:MM.
 */
export function formatTime(timeStr: string): string {
  if (!timeStr) return "—";
  return timeStr.substring(0, 5);
}

/**
 * Compatibilidade para módulos antigos. Toda mensagem passa pela política
 * pública central e nunca retorna o corpo bruto da API.
 */
export function extractApiError(
  error: unknown,
  fallback = "Ocorreu um erro inesperado. Tente novamente.",
): string {
  return getPublicErrorMessage(error, fallback);
}

/**
 * Trunca texto longo com reticências.
 */
export function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) return str;
  return str.slice(0, maxLength).trimEnd() + "…";
}

/**
 * Gera iniciais a partir de um nome completo.
 */
export function getInitials(name: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0][0].toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Data de hoje no fuso de quem usa (AAAA-MM-DD). toISOString usaria UTC e
 * viraria "amanhã" depois das 21h no Brasil. */
export function todayISO(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Lê uma data. "AAAA-MM-DD" sozinha seria meia-noite em UTC e apareceria como
 * o dia anterior no Brasil; aqui ela vale o próprio dia. */
export function parseDate(value: string | Date): Date {
  const dateOnly = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return new Date(dateOnly ? `${value}T12:00:00` : value);
}
