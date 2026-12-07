import { AGENDA } from "./agenda";
import { COMUNICACOES } from "./comunicacoes";
import { DOCUMENTOS } from "./documentos";
import { FINANCEIRO } from "./financeiro";
import { FORMULARIOS } from "./formularios";
import { LIA } from "./lia";
import { PRONTUARIO } from "./prontuario";
import { RELATORIOS } from "./relatorios";
import type { ModuleSpec } from "./types";

/** Na ordem em que aparecem no menu e na página de módulos. */
export const MODULES: ModuleSpec[] = [AGENDA, PRONTUARIO, DOCUMENTOS, FORMULARIOS, FINANCEIRO, RELATORIOS, COMUNICACOES, LIA];

export function moduleBySlug(slug: string): ModuleSpec | undefined {
  return MODULES.find((spec) => spec.slug === slug);
}
