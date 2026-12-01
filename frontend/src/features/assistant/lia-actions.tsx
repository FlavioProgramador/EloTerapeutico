"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarClock,
  CalendarPlus,
  CalendarX,
  Check,
  CircleDollarSign,
  Loader2,
  MessageCircle,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { agendaService } from "@/features/agenda/services/agenda.service";
import type { CreateAppointmentPayload } from "@/features/agenda/types";
import { communicationsService } from "@/features/communications/communications.service";
import type { CreateCommunicationPayload } from "@/features/communications/types";
import { financeiroService } from "@/features/financeiro/services/financeiro.service";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";
import type { CreateTransactionPayload } from "@/types";

import { updateAssistantAction, type AssistantAction, type AssistantActionKind } from "./api";

const ICONS: Record<AssistantActionKind, React.ComponentType<{ className?: string }>> = {
  agendar: CalendarPlus,
  remarcar: CalendarClock,
  cancelar: CalendarX,
  cobrar: CircleDollarSign,
  mensagem: MessageCircle,
};

const CONFIRM_LABEL: Record<AssistantActionKind, string> = {
  agendar: "Confirmar agendamento",
  remarcar: "Confirmar remarcação",
  cancelar: "Desmarcar sessão",
  cobrar: "Criar cobrança",
  mensagem: "Enviar mensagem",
};

const DONE_LINK: Record<AssistantActionKind, { href: string; label: string }> = {
  agendar: { href: "/dashboard/agenda", label: "Ver na agenda" },
  remarcar: { href: "/dashboard/agenda", label: "Ver na agenda" },
  cancelar: { href: "/dashboard/agenda", label: "Ver na agenda" },
  cobrar: { href: "/dashboard/financeiro", label: "Ver no financeiro" },
  mensagem: { href: "/dashboard/comunicacoes", label: "Ver em comunicações" },
};

/** Executa a proposta pela mesma rota que a tela usaria. As permissões,
 * validações e o registro de auditoria são os da rota, não os da Lia. */
async function execute(action: AssistantAction, edits: { body?: string; subject?: string }) {
  const payload = action.payload;
  switch (action.kind) {
    case "agendar":
      return agendaService.appointments.create(payload as unknown as CreateAppointmentPayload);
    case "remarcar":
      return agendaService.appointments.reschedule(Number(action.target), payload as Partial<CreateAppointmentPayload>);
    case "cancelar":
      return agendaService.appointments.transition(Number(action.target), "cancel", payload);
    case "cobrar":
      return financeiroService.create(payload as unknown as CreateTransactionPayload);
    case "mensagem": {
      const message = {
        ...(payload as unknown as CreateCommunicationPayload),
        ...(edits.body !== undefined ? { body: edits.body } : {}),
        ...(edits.subject !== undefined ? { subject: edits.subject } : {}),
      };
      const created = await communicationsService.create(message);
      if (message.channel === "whatsapp_manual" && created?.public_id) {
        // WhatsApp manual: abre a conversa no WhatsApp para o terapeuta enviar.
        const opened = (await communicationsService.action(created.public_id, "open-manual")) as { url?: string };
        if (opened?.url) window.open(opened.url, "_blank", "noopener,noreferrer");
      }
      return { id: created?.public_id };
    }
  }
}

export function LiaActionCard({
  action,
  conversationId,
  messageId,
  onChange,
}: {
  action: AssistantAction;
  conversationId: string | null;
  messageId?: number;
  onChange: (next: AssistantAction) => void;
}) {
  const queryClient = useQueryClient();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState(String(action.payload.body ?? ""));
  const [subject, setSubject] = useState(String(action.payload.subject ?? ""));
  const Icon = ICONS[action.kind] ?? Check;
  const isMessage = action.kind === "mensagem";
  const isEmail = isMessage && action.payload.channel === "email";
  const pending = action.status === "proposed";

  async function record(status: "done" | "dismissed", result?: { id?: number | string }) {
    onChange({ ...action, status, result });
    if (conversationId && messageId) {
      // Só guarda o desfecho no histórico; se falhar, a ação já foi feita.
      await updateAssistantAction(conversationId, messageId, action.id, status, result).catch(() => undefined);
    }
  }

  async function confirm() {
    if (isMessage && body.trim().length < 5) {
      setError("Escreva a mensagem antes de enviar.");
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const created = (await execute(action, isMessage ? { body, ...(isEmail ? { subject } : {}) } : {})) as
        | { id?: number | string }
        | undefined;
      await record("done", created?.id !== undefined ? { id: created.id } : undefined);
      for (const key of [["agenda"], ["appointments"], ["financeiro"], ["transactions"], ["communications"]]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
      toast.success(action.kind === "mensagem" ? "Mensagem registrada." : "Feito.");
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

      {isMessage && pending && (
        <div className="mt-3 grid gap-2">
          {isEmail && (
            <label className="grid gap-1 text-xs text-muted-foreground">
              Assunto
              <input
                className={fieldControlClass}
                value={subject}
                maxLength={120}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>
          )}
          <label className="grid gap-1 text-xs text-muted-foreground">
            Texto da mensagem (pode editar)
            <textarea
              className={cn(fieldTextareaClass, "min-h-28")}
              value={body}
              maxLength={2000}
              onChange={(event) => setBody(event.target.value)}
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
            disabled={running}
            onClick={() => void confirm()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-medium text-background transition hover:opacity-90 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            {CONFIRM_LABEL[action.kind]}
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => void record("dismissed")}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3.5 text-[13px] text-muted-foreground transition hover:text-foreground disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Descartar
          </button>
        </div>
      ) : action.status === "done" ? (
        <div className="mt-3 border-t border-foreground/[0.07] pt-3">
          <Link href={DONE_LINK[action.kind].href} className="text-[13px] font-medium text-primary hover:underline">
            {DONE_LINK[action.kind].label}
          </Link>
        </div>
      ) : null}
    </section>
  );
}
