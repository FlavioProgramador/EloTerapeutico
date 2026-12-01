/**
 * Links que o consultório envia ao paciente. O campo "cole aqui" da landing só
 * abre caminhos do próprio site: nada de redirecionar para outro domínio.
 */

export type PatientLinkKind = "cadastro" | "sessao" | "teleconsulta";

const KINDS: Array<[RegExp, PatientLinkKind]> = [
  [/^\/cadastro-paciente\/?$/, "cadastro"],
  [/^\/comunicacoes\/acao\/[^/]+\/?$/, "sessao"],
  [/^\/consulta-online\/.+/, "teleconsulta"],
];

export const PATIENT_LINK_LABEL: Record<PatientLinkKind, string> = {
  cadastro: "Link de cadastro reconhecido. Abrindo o formulário…",
  sessao: "Link da sua sessão reconhecido. Abrindo…",
  teleconsulta: "Link da teleconsulta reconhecido. Abrindo a sala…",
};

export type PatientLinkResult =
  | { ok: true; kind: PatientLinkKind; href: string }
  | { ok: false; reason: "empty" | "invalid" | "foreign" | "unknown" };

/** Confere o link colado e devolve o caminho interno para abrir. */
export function parsePatientLink(raw: string, origin: string): PatientLinkResult {
  const value = raw.trim();
  if (!value) return { ok: false, reason: "empty" };
  let url: URL;
  try {
    // Aceita link completo ou só o caminho ("/cadastro-paciente#token=...").
    url = new URL(value.startsWith("/") ? value : value.includes("://") ? value : `https://${value}`, origin);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (url.origin !== new URL(origin).origin) return { ok: false, reason: "foreign" };
  const match = KINDS.find(([pattern]) => pattern.test(url.pathname));
  if (!match) return { ok: false, reason: "unknown" };
  return { ok: true, kind: match[1], href: `${url.pathname}${url.search}${url.hash}` };
}

export const OPEN_PATIENT_SHEET = "lp:patient-sheet";

/** Abre o painel "Sou paciente" de qualquer lugar da landing. */
export function openPatientSheet(options: { faq?: boolean } = {}) {
  window.dispatchEvent(new CustomEvent(OPEN_PATIENT_SHEET, { detail: options }));
}
