/** Documento da sessão: modelos que usam `{{sessao.*}}` só saem a partir de uma sessão realizada. */

const SESSION_PLACEHOLDER = /{{\s*sessao\.[a-z_]+\s*}}/;

type TemplateContent = {
  content?: string;
  header_content?: string;
  footer_content?: string;
  /** Vem pronto na lista de modelos, que não traz o conteúdo. */
  uses_session?: boolean;
};

export function usesSession(template: TemplateContent): boolean {
  if (typeof template.uses_session === "boolean") return template.uses_session;
  return [template.content ?? "", template.header_content ?? "", template.footer_content ?? ""].some((text) =>
    SESSION_PLACEHOLDER.test(text),
  );
}

/** Sessão escolhida na agenda, como aparece no modal de emissão. */
export interface DocumentSession {
  id: number;
  patientId: number;
  label: string;
}

const pad = (value: number) => String(value).padStart(2, "0");

function clock(date: Date) {
  return date.getMinutes() === 0 ? `${date.getHours()}h` : `${date.getHours()}h${pad(date.getMinutes())}`;
}

/** "03/03/2026, 14h às 14h50 · Online" no fuso de quem está usando o sistema. */
export function sessionLabel(start: string, end: string, modality?: string): string {
  const from = new Date(start);
  const to = new Date(end);
  const day = `${pad(from.getDate())}/${pad(from.getMonth() + 1)}/${from.getFullYear()}`;
  return `${day}, ${clock(from)} às ${clock(to)}${modality ? ` · ${modality}` : ""}`;
}

/** Abre Documentos com o paciente e a sessão já escolhidos. */
export function sessionDocumentUrl(patientId: number, appointmentId: number): string {
  return `/dashboard/documentos?tab=generated&patient=${patientId}&sessao=${appointmentId}`;
}
