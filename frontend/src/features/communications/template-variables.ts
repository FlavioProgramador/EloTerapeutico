import type { CommunicationChannel } from "./types";

/**
 * Catálogo das variáveis aceitas nos modelos de mensagem.
 *
 * Espelha `ALLOWED_TEMPLATE_VARIABLES` do backend
 * (apps/communications/constants.py). Os exemplos são fictícios e servem só
 * para a prévia; nenhum dado de paciente é usado aqui.
 */
export interface TemplateVariable {
  name: string;
  label: string;
  sample: string;
}

export interface TemplateVariableGroup {
  id: string;
  label: string;
  variables: TemplateVariable[];
}

const EXAMPLE_LINK = "https://elo.exemplo/acao/AbC123";

export const TEMPLATE_VARIABLE_GROUPS: TemplateVariableGroup[] = [
  {
    id: "patient",
    label: "Paciente",
    variables: [
      { name: "patient_name", label: "Nome do paciente", sample: "Ana Exemplo" },
      { name: "guardian_name", label: "Responsável", sample: "Marcos Exemplo" },
      { name: "payer_name", label: "Quem paga", sample: "Marcos Exemplo" },
    ],
  },
  {
    id: "practice",
    label: "Consultório",
    variables: [
      { name: "therapist_name", label: "Profissional", sample: "Helena Prado" },
      { name: "clinic_name", label: "Consultório", sample: "Espaço Cuidar" },
      { name: "support_email", label: "E-mail de contato", sample: "contato@exemplo.com" },
    ],
  },
  {
    id: "appointment",
    label: "Sessão",
    variables: [
      { name: "appointment_date", label: "Data", sample: "12/03/2027" },
      { name: "appointment_time", label: "Horário", sample: "14:30" },
      { name: "appointment_duration", label: "Duração (min)", sample: "50" },
      { name: "appointment_modality", label: "Modalidade", sample: "Presencial" },
      { name: "appointment_location", label: "Local", sample: "Presencial" },
      { name: "meeting_link", label: "Link da sala online", sample: "https://elo.exemplo/sala/XyZ789" },
      { name: "confirmation_link", label: "Link para confirmar", sample: EXAMPLE_LINK },
      { name: "cancellation_link", label: "Link para cancelar", sample: EXAMPLE_LINK },
      { name: "reschedule_link", label: "Link para remarcar", sample: EXAMPLE_LINK },
    ],
  },
  {
    id: "forms",
    label: "Formulários e documentos",
    variables: [
      { name: "form_name", label: "Formulário", sample: "Questionário de acolhimento" },
      { name: "form_link", label: "Link do formulário", sample: EXAMPLE_LINK },
      { name: "form_due_date", label: "Prazo do formulário", sample: "15/03/2027" },
      { name: "document_name", label: "Documento", sample: "Declaração de comparecimento" },
      { name: "document_link", label: "Link do documento", sample: EXAMPLE_LINK },
      { name: "document_expiration_date", label: "Validade do documento", sample: "20/03/2027" },
    ],
  },
  {
    id: "finance",
    label: "Financeiro",
    variables: [
      { name: "payment_amount", label: "Valor", sample: "R$ 180,00" },
      { name: "payment_due_date", label: "Vencimento", sample: "10/03/2027" },
      { name: "payment_status", label: "Situação do pagamento", sample: "Pendente" },
      { name: "receipt_link", label: "Link do recibo", sample: EXAMPLE_LINK },
      { name: "package_remaining_sessions", label: "Sessões restantes no pacote", sample: "2" },
    ],
  },
];

export const TEMPLATE_VARIABLES: Record<string, TemplateVariable> = Object.fromEntries(
  TEMPLATE_VARIABLE_GROUPS.flatMap((group) =>
    group.variables.map((variable) => [variable.name, variable]),
  ),
);

/** Mesmo rodapé que o backend acrescenta a toda mensagem enviada a pacientes. */
export const OPERATIONAL_FOOTER =
  "Esta mensagem é destinada a comunicações administrativas. " +
  "Em caso de emergência, procure o serviço de emergência da sua região.";

const VARIABLE_RE = /{{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*}}/g;

export type TemplatePart =
  | { kind: "text"; value: string }
  | { kind: "variable"; name: string; known: boolean };

/** Quebra o texto em trechos e variáveis, para destacar `{{variavel}}`. */
export function splitTemplate(text: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(VARIABLE_RE)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push({ kind: "text", value: text.slice(cursor, index) });
    parts.push({ kind: "variable", name: match[1], known: match[1] in TEMPLATE_VARIABLES });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push({ kind: "text", value: text.slice(cursor) });
  return parts;
}

export function extractVariables(text: string): string[] {
  return Array.from(new Set(Array.from(text.matchAll(VARIABLE_RE), (match) => match[1])));
}

export function unknownVariables(text: string): string[] {
  return extractVariables(text).filter((name) => !(name in TEMPLATE_VARIABLES));
}

/** Substitui as variáveis pelos exemplos fictícios. */
export function renderTemplatePreview(text: string): string {
  return text.replace(VARIABLE_RE, (whole, name: string) =>
    name in TEMPLATE_VARIABLES ? TEMPLATE_VARIABLES[name].sample : whole,
  );
}

/** Insere `{{nome}}` na posição do cursor e devolve o novo texto e o novo cursor. */
export function insertVariable(
  text: string,
  name: string,
  selectionStart: number,
  selectionEnd = selectionStart,
): { text: string; cursor: number } {
  const start = Math.max(0, Math.min(selectionStart, text.length));
  const end = Math.max(start, Math.min(selectionEnd, text.length));
  const token = `{{${name}}}`;
  return {
    text: `${text.slice(0, start)}${token}${text.slice(end)}`,
    cursor: start + token.length,
  };
}

export interface ChannelLimit {
  /** Limite máximo aceito pelo canal ou pelo backend. */
  max: number;
  /** Rótulo curto para a contagem. */
  label: string;
  /** Tamanho de um segmento (SMS); ausente nos demais canais. */
  segment?: number;
}

export const CHANNEL_LIMITS: Record<CommunicationChannel, ChannelLimit> = {
  email: { max: 10000, label: "E-mail" },
  whatsapp: { max: 4096, label: "WhatsApp Business" },
  whatsapp_manual: { max: 4096, label: "WhatsApp manual" },
  sms: { max: 1600, label: "SMS", segment: 160 },
  in_app: { max: 500, label: "Notificação interna" },
};

const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
  "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";

/** Quantos SMS a mensagem ocupa (acentos fora do GSM-7 reduzem o segmento para 70). */
export function smsSegments(text: string): { segments: number; perSegment: number } {
  if (!text) return { segments: 0, perSegment: 160 };
  const unicode = Array.from(text).some((char) => !GSM_BASIC.includes(char));
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const length = Array.from(text).length;
  if (length <= single) return { segments: 1, perSegment: single };
  return { segments: Math.ceil(length / multi), perSegment: multi };
}

export interface CharacterReport {
  length: number;
  max: number;
  overLimit: boolean;
  segments?: number;
}

/**
 * Contagem de caracteres da mensagem como o paciente vai recebê-la: com os
 * exemplos no lugar das variáveis e o rodapé automático (exceto na
 * notificação interna, que vai para o próprio profissional).
 */
export function characterReport(body: string, channel: CommunicationChannel): CharacterReport {
  const limit = CHANNEL_LIMITS[channel];
  const rendered = renderTemplatePreview(body).trimEnd();
  const finalText =
    channel === "in_app" || !rendered ? rendered : `${rendered}\n\n${OPERATIONAL_FOOTER}`;
  const length = Array.from(finalText).length;
  return {
    length,
    max: limit.max,
    overLimit: length > limit.max,
    segments: limit.segment ? smsSegments(finalText).segments : undefined,
  };
}

export const TEMPLATE_CATEGORY_LABEL: Record<string, string> = {
  appointment_confirmation: "Confirmação de consulta",
  appointment_reminder: "Lembrete de consulta",
  appointment_rescheduled: "Consulta reagendada",
  appointment_canceled: "Consulta cancelada",
  form_request: "Solicitação de formulário",
  form_reminder: "Lembrete de formulário",
  document_available: "Documento disponível",
  document_signature: "Assinatura de documento",
  payment_due: "Pagamento perto do vencimento",
  payment_overdue: "Pagamento vencido",
  payment_confirmed: "Pagamento confirmado",
  package_ending: "Pacote perto do fim",
  patient_message: "Mensagem ao paciente",
  system_notification: "Notificação do sistema",
  other: "Outro",
};

export interface TemplateFilterInput {
  name: string;
  description?: string;
  subject_template?: string;
  body_template: string;
  channel: string;
  category: string;
  is_active: boolean;
}

export interface TemplateFilters {
  search: string;
  channel: string;
  category: string;
  status: "" | "active" | "inactive";
}

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** Filtro local da lista de modelos (busca sem acento, canal, categoria e situação). */
export function filterTemplates<T extends TemplateFilterInput>(items: T[], filters: TemplateFilters): T[] {
  const query = normalize(filters.search.trim());
  return items.filter((item) => {
    if (filters.channel && item.channel !== filters.channel) return false;
    if (filters.category && item.category !== filters.category) return false;
    if (filters.status === "active" && !item.is_active) return false;
    if (filters.status === "inactive" && item.is_active) return false;
    if (!query) return true;
    const haystack = normalize(
      [item.name, item.description ?? "", item.subject_template ?? "", item.body_template].join(" "),
    );
    return haystack.includes(query);
  });
}
