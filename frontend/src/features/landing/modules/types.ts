/** Conteúdo de uma página de módulo. Telas recriadas em código, com dados fictícios. */

import type { ReactNode } from "react";

export type RoleKey = "owner" | "admin" | "therapist" | "receptionist" | "finance" | "viewer";
export type AccessLevel = "all" | "own" | "view" | "none";

export interface ModuleTab {
  id: string;
  label: string;
  title: string;
  text: string;
  /** Três pontos curtos que aparecem embaixo da tela. */
  points: [string, string, string];
  screen: ReactNode;
  isNew?: boolean;
}

export interface Photo {
  src: string;
  alt: string;
}

export interface ModuleSpec {
  slug: string;
  name: string;
  /** Primeira linha do título e a parte em itálico. */
  title: [string, string];
  lead: string;
  hero: { photo: Photo; screen: ReactNode; floats: [ReactNode, ReactNode] };
  /** Números que contam ao aparecer: só fatos do produto. */
  stats: Array<{ value: number; suffix?: string; label: string }>;
  pains: { photo: Photo; title: [string, string]; items: Array<{ before: string; after: string }> };
  tabs: ModuleTab[];
  /** Como o módulo conversa com os outros. */
  links: Array<{ module: string; slug: string; text: string }>;
  access: Record<RoleKey, { level: AccessLevel; text: string }>;
  faq: Array<{ q: string; a: string }>;
  next?: { slug: string; name: string };
}

export const ROLE_LABELS: Record<RoleKey, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  therapist: "Terapeuta",
  receptionist: "Recepção",
  finance: "Financeiro",
  viewer: "Somente leitura",
};

export const LEVEL_LABELS: Record<AccessLevel, string> = {
  all: "Toda a equipe",
  own: "Só o próprio",
  view: "Só consulta",
  none: "Sem acesso",
};
