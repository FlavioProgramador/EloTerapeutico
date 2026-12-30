"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CalendarClock,
  CalendarPlus,
  CalendarX,
  CalendarCheck2,
  CalendarOff,
  Check,
  CircleDollarSign,
  ReceiptText,
  Wallet,
  ClipboardList,
  Copy,
  FilePlus2,
  FileText,
  Loader2,
  ListPlus,
  MessageCircle,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { agendaService } from "@/features/agenda/services/agenda.service";
import type { CreateAppointmentPayload, CreateScheduleBlockPayload } from "@/features/agenda/types";
import { communicationsService } from "@/features/communications/communications.service";
import { LIA_TEMPLATE_DRAFT_URL, liaTemplateDraft, type LiaTemplateDraft } from "@/features/documents/lia-template-draft";
import { documentsService } from "@/features/documents/services/documents.service";
import { LIA_DRAFT_URL, saveLiaDraft } from "@/features/forms/lia-form-draft";
import { emailPatientForm, sendPatientForm, type FormChoice } from "@/features/forms/patient-forms";
import type { FormPayload } from "@/features/forms/types";
import type { CreateCommunicationPayload } from "@/features/communications/types";
import {
  financeiroService,
  type ChargeAppointmentsPayload,
  type RegisterPaymentPayload,
} from "@/features/financeiro/services/financeiro.service";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";
import type { CreateTransactionPayload } from "@/types";

import { SessionOutcomeFields } from "./session-outcome-fields";
import {
  markedRows,
  registeredText,
  registerOutcomes,
  sessionProgress,
  sessionRows,
  withRegistered,
} from "./session-outcomes";
import { updateAssistantAction, type AssistantAction, type AssistantActionKind } from "./api";

const ICONS: Record<AssistantActionKind, React.ComponentType<{ className?: string }>> = {
  agendar: CalendarPlus,
  remarcar: CalendarClock,
  cancelar: CalendarX,
  cobrar: CircleDollarSign,
  mensagem: MessageCircle,
  documento: FileText,
  formulario: ClipboardList,
  lembrete_formulario: BellRing,
  criar_formulario: ListPlus,
  enviar_documento: Send,
  criar_modelo_documento: FilePlus2,
  desfecho: CalendarCheck2,
  bloquear: CalendarOff,
  cobrar_sessoes: ReceiptText,
  receber: Wallet,
};

const CONFIRM_LABEL: Record<AssistantActionKind, string> = {
  agendar: "Confirmar agendamento",
  remarcar: "Confirmar remarcação",
  cancelar: "Desmarcar sessão",
  cobrar: "Criar cobrança",
  mensagem: "Enviar mensagem",
  documento: "Criar rascunho",
  formulario: "Enviar formulário",
  lembrete_formulario: "Enviar lembrete",
  criar_formulario: "Abrir no editor",
  enviar_documento: "Enviar por e-mail",
  criar_modelo_documento: "Abrir no editor",
  desfecho: "Registrar sessões",
  bloquear: "Bloquear agenda",
  cobrar_sessoes: "Gerar cobranças",
  receber: "Registrar pagamento",
};

const DONE_LINK: Record<AssistantActionKind, { href: string; label: string }> = {
  agendar: { href: "/dashboard/agenda", label: "Ver na agenda" },
  remarcar: { href: "/dashboard/agenda", label: "Ver na agenda" },
  cancelar: { href: "/dashboard/agenda", label: "Ver na agenda" },
  cobrar: { href: "/dashboard/financeiro", label: "Ver no financeiro" },
  mensagem: { href: "/dashboard/comunicacoes", label: "Ver em comunicações" },
  documento: { href: "/dashboard/documentos?tab=generated", label: "Revisar o rascunho em documentos" },
  formulario: { href: "/dashboard/patients", label: "Ver no cadastro do paciente" },
  lembrete_formulario: { href: "/dashboard/formularios", label: "Ver em formulários" },
  criar_formulario: { href: "/dashboard/formularios", label: "Ver formulários" },
  enviar_documento: { href: "/dashboard/documentos?tab=generated", label: "Ver em documentos emitidos" },
  criar_modelo_documento: { href: "/dashboard/documentos?tab=templates", label: "Ver modelos de documento" },
  desfecho: { href: "/dashboard/agenda", label: "Ver na agenda" },
  bloquear: { href: "/dashboard/agenda", label: "Ver na agenda" },
  cobrar_sessoes: { href: "/dashboard/financeiro", label: "Ver no financeiro" },
  receber: { href: "/dashboard/financeiro", label: "Ver no financeiro" },
};

function doneLink(action: AssistantAction) {
  const patientId = Number(action.payload.patient_id);
  if (action.kind === "documento" && patientId) {
    return { ...DONE_LINK.documento, href: `/dashboard/documentos?tab=generated&patient=${patientId}` };
  }
  if (action.kind === "formulario" && patientId) {
    return { ...DONE_LINK.formulario, href: `/dashboard/patients/${patientId}` };
  }
  return DONE_LINK[action.kind];
}

/** Executa a proposta pela mesma rota que a tela usaria. As permissões,
 * validações e o registro de auditoria são os da rota, não os da Lia. */
export async function executeAction(action: AssistantAction) {
  const payload = action.payload;
  switch (action.kind) {
    case "agendar":
      return agendaService.appointments.create(payload as unknown as CreateAppointmentPayload);
    case "remarcar":
      return agendaService.appointments.reschedule(Number(action.target), payload as Partial<CreateAppointmentPayload>);
    case "cancelar":
      return agendaService.appointments.transition(Number(action.target), "cancel", payload);
    case "bloquear":
      return agendaService.blocks.create(payload as unknown as CreateScheduleBlockPayload);
    case "cobrar_sessoes":
      // Quem já ganhou cobrança depois da proposta é pulado pela rota, sem duplicar.
      await financeiroService.chargeAppointments(payload as unknown as ChargeAppointmentsPayload);
      return undefined;
    case "receber": {
      const paid = await financeiroService.registerPayment(Number(action.target), payload as unknown as RegisterPaymentPayload);
      return { id: paid.id };
    }
    case "desfecho":
      // Várias rotas em um cartão só: ver confirmSessions.
      throw new Error("LIA_SESSIONS_CARD");
    case "cobrar":
      return financeiroService.create(payload as unknown as CreateTransactionPayload);
    case "mensagem": {
      const message = payload as unknown as CreateCommunicationPayload;
      const created = await communicationsService.create(message);
      if (message.channel === "whatsapp_manual" && created?.public_id) {
        // WhatsApp manual: abre a conversa no WhatsApp para o terapeuta enviar.
        const opened = (await communicationsService.action(created.public_id, "open-manual")) as { url?: string };
        if (opened?.url) window.open(opened.url, "_blank", "noopener,noreferrer");
      }
      return { id: created?.public_id };
    }
    case "documento": {
      // Só o rascunho: o texto é revisado em Documentos antes de virar PDF.
      const draft = await documentsService.createGenerated(
        payload as unknown as { template_public_id: string; patient_id: number; title?: string },
      );
      return { id: draft.public_id };
    }
    case "formulario": {
      const patientId = Number(payload.patient_id);
      const issued = await sendPatientForm(patientId, payload.choice as FormChoice);
      if (payload.by_email) {
        await emailPatientForm(patientId, issued.id);
        return { id: issued.id };
      }
      // O link carrega o acesso do paciente: fica só nesta tela, fora do histórico.
      return { id: issued.id, link: new URL(issued.path, window.location.origin).toString() };
    }
    case "lembrete_formulario": {
      // Reenvia o mesmo pedido com um link novo; a rota recusa se já foi respondido.
      const submissionId = Number(payload.submission_id);
      await emailPatientForm(Number(payload.patient_id), submissionId);
      return { id: submissionId };
    }
    case "criar_formulario": {
      // Só leva o rascunho ao editor; o formulário nasce quando o terapeuta salvar lá.
      saveLiaDraft(payload as unknown as FormPayload);
      return { go: LIA_DRAFT_URL };
    }
    case "enviar_documento": {
      // Mesmo envio da aba Emitidos: e-mail do cadastro com link pessoal de 72 horas.
      const publicId = String(payload.document_public_id);
      await documentsService.sendGeneratedByEmail(publicId);
      return { id: publicId };
    }
    case "criar_modelo_documento": {
      // Só leva o texto ao editor de modelos; o modelo nasce quando o terapeuta salvar lá.
      liaTemplateDraft.save(payload as unknown as LiaTemplateDraft);
      return { go: LIA_TEMPLATE_DRAFT_URL };
    }
  }
}

const SUCCESS: Partial<Record<AssistantActionKind, string>> = {
  mensagem: "Mensagem registrada.",
  documento: "Rascunho criado. Revise antes de gerar o PDF.",
  formulario: "Formulário enviado por e-mail.",
  lembrete_formulario: "Lembrete enviado por e-mail.",
  enviar_documento: "Documento enviado por e-mail.",
  bloquear: "Agenda bloqueada.",
  cobrar_sessoes: "Cobranças geradas.",
  receber: "Pagamento registrado.",
};

/** Telas que podem estar abertas atrás do mini chat e precisam mostrar o resultado. */
const REFRESH_AFTER_ACTION = [
  ["agenda"],
  ["appointments"],
  ["dashboard"],
  ["financeiro"],
  ["transactions"],
  ["unbilledAppointments"],
  ["communications"],
  ["documents"],
  ["patient-forms"],
  ["form-responses"],
  ["forms"],
  ["assistant", "briefing"],
  ["assistant", "weekly"],
];

async function copyLink(link: string) {
  try {
    await navigator.clipboard.writeText(link);
    toast.success("Link do formulário copiado. Envie para o paciente.");
  } catch {
    toast.success("Formulário pronto. Copie o link no cartão.");
  }
}

export function LiaActionCard({
  action,
  conversationId,
  messageId,
  busy = false,
  onChange,
}: {
  action: AssistantAction;
  conversationId: string | null;
  messageId?: number;
  /** Envio em lote em andamento: evita confirmar a mesma mensagem duas vezes. */
  busy?: boolean;
  onChange: (next: AssistantAction) => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // O texto editado fica na própria proposta, para o envio em lote usar a mesma versão.
  const body = String(action.payload.body ?? "");
  const subject = String(action.payload.subject ?? "");
  const edit = (changes: { body?: string; subject?: string }) =>
    onChange({ ...action, payload: { ...action.payload, ...changes } });
  const [link, setLink] = useState<string | null>(null);
  const Icon = ICONS[action.kind] ?? Check;
  const sessions = sessionRows(action.payload.sessions);
  const isMessage = action.kind === "mensagem";
  const isEmail = isMessage && action.payload.channel === "email";
  const pending = action.status === "proposed";

  async function record(status: "done" | "dismissed", result?: { id?: number | string }, rows = sessions) {
    onChange({ ...action, status, result, payload: rows.length ? { ...action.payload, sessions: rows } : action.payload });
    if (conversationId && messageId) {
      // Só guarda o desfecho no histórico; se falhar, a ação já foi feita.
      const saved = rows.length ? sessionProgress(rows) : result;
      await updateAssistantAction(conversationId, messageId, action.id, status, saved).catch(() => undefined);
    }
  }

  function refreshScreens() {
    for (const queryKey of REFRESH_AFTER_ACTION) void queryClient.invalidateQueries({ queryKey });
  }

  /** Registra as marcadas; as que falharem ficam no cartão, com o motivo, para tentar de novo. */
  async function confirmSessions() {
    if (markedRows(sessions).length === 0) {
      setError("Marque pelo menos uma sessão como realizada ou falta.");
      return;
    }
    setRunning(true);
    setError(null);
    const { done, failures } = await registerOutcomes(
      sessions,
      (id, route) => agendaService.appointments.transition(id, route),
      (err) => getPublicErrorMessage(err, "não foi possível registrar"),
    );
    if (done.length > 0) {
      refreshScreens();
      toast.success(registeredText(done.length));
    }
    const rows = withRegistered(sessions, done);
    if (failures.length > 0) {
      onChange({ ...action, payload: { ...action.payload, sessions: rows } });
      setError(failures.map((item) => `${item.label}: ${item.reason}`).join(" · "));
      if (conversationId && messageId) {
        // Guarda o andamento: ao reabrir a conversa, só as que faltam continuam no cartão.
        await updateAssistantAction(conversationId, messageId, action.id, "proposed", sessionProgress(rows)).catch(
          () => undefined,
        );
      }
    } else {
      await record("done", undefined, rows);
    }
    setRunning(false);
  }

  async function confirm() {
    if (action.kind === "desfecho") return confirmSessions();
    if (isMessage && body.trim().length < 5) {
      setError("Escreva a mensagem antes de enviar.");
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const created = (await executeAction(action)) as
        | { id?: number | string; link?: string; go?: string }
        | undefined;
      await record("done", created?.id !== undefined ? { id: created.id } : undefined);
      refreshScreens();
      if (created?.go) {
        router.push(created.go);
      } else if (created?.link) {
        setLink(created.link);
        await copyLink(created.link);
      } else {
        toast.success(SUCCESS[action.kind] ?? "Feito.");
      }
    } catch (err) {
      setError(getPublicErrorMessage(err, "Não foi possível concluir. Confira os dados e tente de novo."));
    } finally {
      setRunning(false);
    }
  }

  return (
    <section
      aria-label={action.title}
      className={cn(
        "rounded-2xl border bg-card/80 p-3.5 transition",
        pending ? "border-primary/35 shadow-[0_18px_40px_-28px_rgba(0,0,0,0.5)]" : "border-border opacity-90",
      )}
    >
      <header className="flex items-center gap-2.5">
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-[10px]",
            action.status === "done" ? "bg-success-soft text-success" : "bg-primary-soft text-primary",
          )}
        >
          {action.status === "done" ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium">{action.title}</p>
          <p className="text-xs text-muted-foreground">
            {action.status === "done"
              ? "Confirmado por você"
              : action.status === "dismissed"
                ? "Descartado"
                : "Nada foi feito ainda. Revise e confirme."}
          </p>
        </div>
      </header>

      <ul className="mt-3 grid gap-1 text-[13px]">
        {action.summary.map((line) => (
          <li
            key={line}
            className={cn("flex gap-2", line.startsWith("Atenção") && "font-medium text-warning")}
          >
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            {line}
          </li>
        ))}
      </ul>

      {action.kind === "desfecho" && (
        <SessionOutcomeFields
          rows={sessions}
          disabled={running}
          readOnly={!pending}
          onChange={(rows) => onChange({ ...action, payload: { ...action.payload, sessions: rows } })}
        />
      )}

      {isMessage && pending && (
        <div className="mt-3 grid gap-2">
          {isEmail && (
            <label className="grid gap-1 text-xs text-muted-foreground">
              Assunto
              <input
                className={fieldControlClass}
                value={subject}
                maxLength={120}
                onChange={(event) => edit({ subject: event.target.value })}
              />
            </label>
          )}
          <label className="grid gap-1 text-xs text-muted-foreground">
            Texto da mensagem (pode editar)
            <textarea
              disabled={running || busy}
              className={cn(fieldTextareaClass, "min-h-28")}
              value={body}
              maxLength={2000}
              onChange={(event) => edit({ body: event.target.value })}
            />
          </label>
        </div>
      )}
      {isMessage && !pending && body && (
        <p className="mt-2 whitespace-pre-wrap rounded-xl bg-secondary/60 px-3 py-2 text-[13px]">{body}</p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
          {error}
        </p>
      )}

      {pending ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-foreground/[0.07] pt-3">
          <button
            type="button"
            disabled={running || busy}
            onClick={() => void confirm()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-medium text-background transition hover:opacity-90 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {CONFIRM_LABEL[action.kind]}
          </button>
          <button
            type="button"
            disabled={running || busy}
            onClick={() => void record("dismissed")}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3.5 text-[13px] text-muted-foreground transition hover:text-foreground disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Descartar
          </button>
        </div>
      ) : action.status === "done" ? (
        <div className="mt-3 grid gap-2 border-t border-foreground/[0.07] pt-3">
          {link ? (
            <div className="flex items-center gap-2">
              <input
                readOnly
                aria-label="Link do formulário"
                value={link}
                onFocus={(event) => event.target.select()}
                className={cn(fieldControlClass, "h-9 min-w-0 flex-1 text-xs")}
              />
              <button
                type="button"
                onClick={() => void copyLink(link)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] transition hover:bg-secondary"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar
              </button>
            </div>
          ) : null}
          <Link href={doneLink(action).href} className="text-[13px] font-medium text-primary hover:underline">
            {doneLink(action).label}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
