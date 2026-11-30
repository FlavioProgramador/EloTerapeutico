"use client";

import { useState } from "react";
import { RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { todayISO } from "@/lib/utils";

import { type PayoutDetail, usePayoutActions, usePayoutDetail } from "../hooks/use-payouts";
import { defaultDueDate, formatPercent } from "../payout-rules";

interface Props {
  id: number;
  canManage: boolean;
  money: (value: string | number) => string;
  onClose: () => void;
}

/** Conferência do fechamento: sessão por sessão, com a regra que valeu em cada uma. */
export function PayoutClosingModal({ id, canManage, money, onClose }: Props) {
  const query = usePayoutDetail(id);
  const data = query.data;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={data?.therapist_name ?? "Fechamento"}
      description={data ? `${data.sessions} ${data.sessions === 1 ? "sessão" : "sessões"} · total de ${money(data.total)}` : undefined}
      className="max-w-2xl"
    >
      {query.isLoading ? (
        <div className="h-40 animate-pulse rounded-xl bg-secondary" aria-busy="true" aria-label="Carregando fechamento" />
      ) : query.isError || !data ? (
        <p role="alert" className="text-sm">
          {getPublicErrorMessage(query.error, "Não foi possível abrir o fechamento.")}
        </p>
      ) : (
        <div className="grid gap-5 text-foreground">
          <ul className="divide-y divide-border">
            {data.items.map((item) => (
              <li key={item.id} className="flex items-start gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{item.patient_name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {new Date(item.session_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}
                    {item.type_label ? ` · ${item.type_label}` : ""} · {item.rule_label}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <b className="block text-sm font-medium tabular-nums">{money(item.amount)}</b>
                  <span className="block text-xs tabular-nums text-muted-foreground">
                    {item.kind === "percent" ? `${formatPercent(item.rate)} de ${money(item.base_value)}` : "valor fixo"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {canManage ? <Actions data={data} money={money} onClose={onClose} /> : null}
        </div>
      )}
    </Modal>
  );
}

function Actions({ data, money, onClose }: { data: PayoutDetail; money: Props["money"]; onClose: () => void }) {
  const { generate, confirm, reopen, discard } = usePayoutActions();
  const ask = useConfirm();
  const [due, setDue] = useState(() => defaultDueDate(data.month, todayISO()));
  const busy = generate.isPending || confirm.isPending || reopen.isPending || discard.isPending;

  async function attempt(action: () => Promise<unknown>, success: string, fallback: string, close = true) {
    try {
      await action();
      toast.success(success);
      if (close) onClose();
    } catch (error) {
      toast.error(getPublicErrorMessage(error, fallback));
    }
  }

  async function redo() {
    try {
      const closings = await generate.mutateAsync({ month: data.month, therapist: data.therapist });
      if (closings.length) toast.success("Rascunho refeito com as regras e sessões de agora.");
      else {
        toast.info("Não sobrou nenhuma sessão a repassar. O rascunho foi removido.");
        onClose();
      }
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível refazer o rascunho."));
    }
  }

  async function remove() {
    const ok = await ask({
      title: "Descartar este rascunho?",
      description: "As sessões voltam para “A fechar”.",
      confirmLabel: "Descartar",
      tone: "danger",
    });
    if (ok) await attempt(() => discard.mutateAsync(data.id), "Rascunho descartado.", "Não foi possível descartar.");
  }

  async function undo() {
    const ok = await ask({
      title: "Reabrir este fechamento?",
      description: "Ele volta a ser rascunho e a despesa em Contas a pagar é cancelada.",
      confirmLabel: "Reabrir",
    });
    if (ok) await attempt(() => reopen.mutateAsync(data.id), "Fechamento reaberto.", "Não foi possível reabrir.", false);
  }

  if (data.status === "confirmed") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <p className="text-[13px] text-muted-foreground">
          {data.expense_status === "deleted"
            ? "A despesa deste fechamento foi excluída."
            : data.can_reopen
              ? `A despesa está em A pagar${data.due_date ? `, no período que inclui ${data.due_date.split("-").reverse().join("/")}` : ""}.`
              : "Com pagamento registrado, o fechamento não reabre."}
        </p>
        {data.can_reopen ? (
          <Button variant="outline" isLoading={reopen.isPending} leftIcon={<RotateCcw className="size-4" />} onClick={() => void undo()}>
            Reabrir
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-4 border-t border-border pt-4">
      {data.outdated > 0 ? (
        <p role="alert" className="rounded-xl bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">
          {data.outdated === 1 ? "1 sessão mudou" : `${data.outdated} sessões mudaram`} depois deste rascunho. Refaça antes de
          confirmar.
        </p>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="grid gap-1.5 text-[13px] font-medium">
          Vencimento da despesa
          <input type="date" required className={fieldControlClass} value={due} onChange={(event) => setDue(event.target.value)} />
        </label>
        <Button
          disabled={!due || busy || data.outdated > 0}
          isLoading={confirm.isPending}
          onClick={() =>
            void attempt(
              () => confirm.mutateAsync({ id: data.id, due_date: due }),
              `Fechamento confirmado. A despesa está em A pagar, com vencimento em ${due.split("-").reverse().join("/")}.`,
              "Não foi possível confirmar.",
            )
          }
        >
          Confirmar {money(data.total)}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <Button size="sm" variant="ghost" disabled={busy} leftIcon={<RefreshCw className="size-4" />} onClick={() => void redo()}>
          Refazer
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} leftIcon={<Trash2 className="size-4" />} onClick={() => void remove()}>
          Descartar
        </Button>
        <span className="text-xs text-muted-foreground">O Elo não faz pagamentos: confirmar só cria a despesa.</span>
      </div>
    </div>
  );
}
