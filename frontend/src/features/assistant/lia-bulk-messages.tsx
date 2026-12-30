"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Mail, MessageCircle } from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { updateAssistantAction, type AssistantAction } from "./api";
import { pendingMessages, recipientName, sendAll, toEmail, type BulkFailure } from "./bulk-messages";
import { executeAction } from "./lia-actions";

/** Barra para confirmar várias mensagens da mesma resposta. */
export function LiaBulkMessages({
  actions,
  conversationId,
  messageId,
  busy,
  onBusyChange,
  onChange,
}: {
  actions: AssistantAction[] | undefined;
  conversationId: string | null;
  messageId?: number;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onChange: (next: AssistantAction) => void;
}) {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failures, setFailures] = useState<BulkFailure[]>([]);
  const pending = pendingMessages(actions);
  const total = (actions ?? []).filter((action) => action.kind === "mensagem").length;

  if (total < 2 || pending.length === 0) return null;

  async function send(action: AssistantAction) {
    const created = (await executeAction(action)) as { id?: string } | undefined;
    const result = created?.id ? { id: created.id } : undefined;
    onChange({ ...action, status: "done", result });
    if (conversationId && messageId) {
      await updateAssistantAction(conversationId, messageId, action.id, "done", result).catch(() => undefined);
    }
  }

  async function run(list: AssistantAction[]) {
    onBusyChange(true);
    setFailures([]);
    setProgress({ done: 0, total: list.length });
    const failed = await sendAll(
      list,
      send,
      (error) => getPublicErrorMessage(error, "Não foi possível enviar."),
      (done) => setProgress({ done, total: list.length }),
    );
    setFailures(failed);
    setProgress(null);
    onBusyChange(false);
    void queryClient.invalidateQueries({ queryKey: ["communications"] });
    void queryClient.invalidateQueries({ queryKey: ["assistant", "briefing"] });
    return list.length - failed.length;
  }

  async function sendAllByEmail() {
    const accepted = await confirm({
      title: `Enviar ${pending.length} ${pending.length === 1 ? "mensagem" : "mensagens"} por e-mail?`,
      description: `Cada paciente recebe a sua, no e-mail do cadastro: ${pending.map(recipientName).join(", ")}.`,
      confirmLabel: "Enviar todas",
    });
    if (!accepted) return;
    const sent = await run(pending.map(toEmail));
    if (sent) toast.success(sent === 1 ? "1 mensagem registrada para envio." : `${sent} mensagens registradas para envio.`);
  }

  const next = pending[0];
  return (
    <section aria-label="Enviar várias mensagens" className="rounded-2xl border border-primary/35 bg-primary-soft/40 p-3.5">
      <p className="text-[13.5px] font-medium">
        {pending.length} de {total} mensagens esperando você confirmar
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">
        No WhatsApp o envio é pelo seu celular, então as conversas abrem uma por vez.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void sendAllByEmail()}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-medium text-background transition hover:opacity-90 disabled:opacity-50"
        >
          {progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
          {progress ? `Enviando ${progress.done} de ${progress.total}` : "Enviar todas por e-mail"}
        </button>
        {next.payload.channel === "whatsapp_manual" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run([next])}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-[13px] transition hover:bg-secondary disabled:opacity-50"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            Abrir a próxima no WhatsApp: {recipientName(next)}
          </button>
        )}
      </div>
      {failures.length > 0 && (
        <div role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
          <p className="font-medium">Não foi possível enviar para:</p>
          <ul className="mt-1 grid gap-0.5">
            {failures.map((failure) => (
              <li key={failure.id}>
                {failure.name}: {failure.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
