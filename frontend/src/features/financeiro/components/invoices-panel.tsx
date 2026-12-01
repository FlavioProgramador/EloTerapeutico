"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileCheck2, SlidersHorizontal, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FiscalChecklist } from "@/features/settings/components/fiscal-checklist";
import { useInvoiceActions, useInvoiceMonth } from "@/features/settings/fiscal";
import { chargeState, monthTotals, sortCharges, type ChargeState, type InvoiceCharge } from "@/features/settings/fiscal-rules";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { formatBRL } from "@/lib/money";
import { cn, todayISO } from "@/lib/utils";

import { shiftMonth } from "../payout-rules";
import { InvoiceModal } from "./invoice-modal";

const SETTINGS_HREF = "/dashboard/configuracoes?tab=nota-fiscal";

const STATE: Record<ChargeState, { label: string; className: string }> = {
  attention: { label: "Conferir", className: "bg-danger-soft text-danger" },
  pending: { label: "Sem documento", className: "bg-warning-soft text-warning" },
  invoice: { label: "Nota emitida", className: "bg-success-soft text-success" },
  receipt: { label: "Receita Saúde", className: "bg-info-soft text-info" },
};

function monthName(month: string) {
  const label = new Date(`${month}-15T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const shortDate = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

/** O mês recebido, com o que falta documentar em cima. */
export function InvoicesPanel({ hidden }: { hidden: boolean }) {
  const current = todayISO().slice(0, 7);
  const [month, setMonth] = useState(current);
  const [openedId, setOpenedId] = useState<number | null>(null);
  const query = useInvoiceMonth(month);
  const { spreadsheet } = useInvoiceActions();
  const data = query.data;
  const money = (value: string | number) => (hidden ? "R$ ••••" : formatBRL(value));
  const charges = sortCharges(data?.charges ?? []);
  const totals = monthTotals(charges);
  const opened = charges.find((charge) => charge.id === openedId);

  return (
    <section aria-labelledby="invoices-title" className="rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:p-5">
        <div>
          <h2 id="invoices-title" className="text-base font-semibold">
            Notas fiscais
          </h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Você emite no portal oficial. Aqui fica o controle do mês.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-border">
            <button type="button" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))} className={stepButton}>
              <ChevronLeft className="size-4" />
            </button>
            <span aria-live="polite" className="min-w-36 text-center text-[13px] font-medium">
              {monthName(month)}
            </span>
            <button type="button" aria-label="Próximo mês" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))} className={stepButton}>
              <ChevronRight className="size-4" />
            </button>
          </div>
          {data?.can_manage && charges.length ? (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Download className="size-4" />}
              isLoading={spreadsheet.isPending}
              onClick={() =>
                spreadsheet.mutate(month, {
                  onSuccess: () => toast.success("Planilha baixada. Ela tem CPF: envie só à contabilidade."),
                  onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível gerar a planilha.")),
                })
              }
            >
              Planilha da contabilidade
            </Button>
          ) : null}
          <Link
            href={SETTINGS_HREF}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-border px-4 text-[13px] font-medium transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" /> Configurar
          </Link>
        </div>
      </header>

      <div className="p-4 sm:p-5">
        {query.isLoading ? (
          <div className="grid gap-2" aria-busy="true" aria-label="Carregando">
            {[1, 2, 3].map((item) => (
              <div key={item} className="h-16 animate-pulse rounded-xl bg-secondary" />
            ))}
          </div>
        ) : query.isError || !data ? (
          <div role="alert" className="grid justify-items-start gap-3 text-sm">
            {getPublicErrorMessage(query.error, "Não foi possível carregar as notas.")}
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : (
          <div className="grid gap-5">
            {!data.checklist.every((step) => step.done) && data.can_manage ? (
              <div className="rounded-xl border border-border p-4">
                <h3 className="text-sm font-medium">Prepare a nota fiscal</h3>
                <FiscalChecklist
                  steps={data.checklist}
                  action={() => (
                    <Link href={SETTINGS_HREF} className="rounded-full px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10">
                      Resolver
                    </Link>
                  )}
                />
              </div>
            ) : null}

            <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
              {(
                [
                  ["Sem documento", totals.pending],
                  ["Com nota", totals.invoice],
                  ["Receita Saúde", totals.receipt],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-2 bg-card px-4 py-3 sm:block">
                  <dt className="text-[13px] text-muted-foreground">{label}</dt>
                  <dd className="text-lg font-medium tabular-nums tracking-tight sm:mt-0.5">{money(value)}</dd>
                </div>
              ))}
            </dl>

            {totals.attention ? (
              <p className="flex gap-2 rounded-xl bg-warning-soft px-4 py-3 text-[13px] text-warning">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {totals.attention === 1 ? "Uma cobrança mudou" : `${totals.attention} cobranças mudaram`} depois do documento. Confira no portal se é
                preciso cancelar ou corrigir.
              </p>
            ) : null}

            {charges.length ? (
              <ul className="grid gap-2">
                {charges.map((charge) => (
                  <ChargeRow key={charge.id} charge={charge} money={money} onOpen={() => setOpenedId(charge.id)} />
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<FileCheck2 className="size-8" />}
                title="Nada recebido neste mês"
                description="As cobranças pagas aparecem aqui para você controlar as notas."
              />
            )}
          </div>
        )}
      </div>
      {opened && data ? (
        <InvoiceModal
          key={opened.id}
          charge={opened}
          description={data.description}
          enabled={data.enabled}
          canManage={data.can_manage}
          money={money}
          onClose={() => setOpenedId(null)}
        />
      ) : null}
    </section>
  );
}

const stepButton =
  "grid size-9 place-items-center rounded-full text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

function ChargeRow({ charge, money, onOpen }: { charge: InvoiceCharge; money: (value: string) => string; onOpen: () => void }) {
  const state = STATE[chargeState(charge)];
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-border p-3.5 text-left transition hover:border-primary/40 hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1 basis-48">
          <span className="block truncate text-sm font-medium">{charge.payer_name || charge.title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {shortDate(charge.paid_on)} · {charge.title}
            {charge.document?.number ? ` · nota ${charge.document.number}` : ""}
            {charge.refunded ? " · estornada" : ""}
          </span>
        </span>
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs", state.className)}>{state.label}</span>
        <b className="font-medium tabular-nums">{money(charge.amount)}</b>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  );
}
