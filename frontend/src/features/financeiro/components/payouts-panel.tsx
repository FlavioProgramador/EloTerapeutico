"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, FilePlus2, HandCoins, SlidersHorizontal, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { formatBRL } from "@/lib/money";
import { cn, todayISO } from "@/lib/utils";

import { type PayoutClosing, usePayoutActions, usePayoutMonth } from "../hooks/use-payouts";
import { shiftMonth } from "../payout-rules";
import { PayoutClosingModal } from "./payout-closing-modal";

const RULES_HREF = "/dashboard/configuracoes?tab=repasse";
const HIDDEN = "R$ ••••";

function monthName(month: string) {
  const label = new Date(`${month}-15T12:00:00Z`).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export const CLOSING_STATUS: Record<string, { label: string; className: string }> = {
  draft: { label: "Rascunho", className: "bg-warning-soft text-warning" },
  pending: { label: "A pagar", className: "bg-info-soft text-info" },
  partial: { label: "Pago em parte", className: "bg-info-soft text-info" },
  paid: { label: "Pago", className: "bg-success-soft text-success" },
  overdue: { label: "Vencido", className: "bg-danger-soft text-danger" },
  cancelled: { label: "Despesa cancelada", className: "bg-secondary text-muted-foreground" },
  refunded: { label: "Despesa estornada", className: "bg-secondary text-muted-foreground" },
  deleted: { label: "Despesa excluída", className: "bg-danger-soft text-danger" },
};

const sessionsLabel = (count: number) => `${count} ${count === 1 ? "sessão" : "sessões"}`;

/** Um mês por vez e uma linha por profissional: a fechar, em rascunho ou confirmado. */
export function PayoutsPanel({ hidden }: { hidden: boolean }) {
  const current = todayISO().slice(0, 7);
  const [month, setMonth] = useState(current);
  const [opened, setOpened] = useState<number | null>(null);
  const query = usePayoutMonth(month);
  const { generate } = usePayoutActions();
  const money = (value: string | number) => (hidden ? HIDDEN : formatBRL(value));
  const data = query.data;

  async function run(therapist?: number) {
    try {
      const closings = await generate.mutateAsync({ month, therapist });
      if (closings.length === 1) setOpened(closings[0].id);
      else if (closings.length) toast.success(`${closings.length} rascunhos prontos para conferir.`);
      else toast.info("Nada a fechar neste mês.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível gerar o fechamento."));
    }
  }

  const openTotal = data?.open.reduce((sum, item) => sum + Number(item.amount), 0) ?? 0;
  const drafts = data?.closings.filter((item) => item.status === "draft") ?? [];
  const confirmed = data?.closings.filter((item) => item.status === "confirmed") ?? [];
  const sum = (rows: PayoutClosing[]) => rows.reduce((total, item) => total + Number(item.total), 0);

  return (
    <section aria-labelledby="payouts-title" className="rounded-2xl border border-border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:p-5">
        <div>
          <h2 id="payouts-title" className="text-base font-semibold">
            {data?.own_only ? "Seus repasses" : "Repasses aos profissionais"}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            {data?.own_only ? "Fechamentos confirmados pela clínica." : "Calculados pelas sessões realizadas no mês."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-border">
            <button type="button" aria-label="Mês anterior" onClick={() => setMonth(shiftMonth(month, -1))} className={stepButton}>
              <ChevronLeft className="size-4" />
            </button>
            <span aria-live="polite" className="min-w-36 text-center text-[13px] font-medium">
              {monthName(month)}
            </span>
            <button
              type="button"
              aria-label="Próximo mês"
              disabled={month >= current}
              onClick={() => setMonth(shiftMonth(month, 1))}
              className={stepButton}
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          {data && !data.own_only ? (
            <Link
              href={RULES_HREF}
              className="inline-flex h-9 items-center gap-2 rounded-full border border-border px-4 text-[13px] font-medium transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Regras
            </Link>
          ) : null}
        </div>
      </header>

      <div className="p-4 sm:p-5">
        {query.isLoading ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Carregando repasses">
            {[0, 1, 2].map((item) => (
              <div key={item} className="h-16 animate-pulse rounded-xl bg-secondary" />
            ))}
          </div>
        ) : query.isError || !data ? (
          <div role="alert" className="grid justify-items-start gap-3 text-sm">
            {getPublicErrorMessage(query.error, "Não foi possível carregar os repasses.")}
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : !data.has_rules && !data.closings.length ? (
          <div className="grid justify-items-center gap-4">
            <EmptyState
              icon={<HandCoins className="size-8" />}
              title="Defina quanto cada profissional recebe"
              description="Uma regra já basta. Por exemplo: 50% de cada sessão realizada."
            />
            {data.can_manage ? (
              <Link
                href={RULES_HREF}
                className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Criar a primeira regra
              </Link>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-5">
            {!data.own_only ? (
              <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3">
                {[
                  ["A fechar", openTotal],
                  ["Em rascunho", sum(drafts)],
                  ["Confirmado", sum(confirmed)],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-2 bg-card px-4 py-3 sm:block">
                    <dt className="text-[13px] text-muted-foreground">{label}</dt>
                    <dd className="text-lg font-medium tabular-nums tracking-tight sm:mt-0.5">{money(value)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}

            {data.without_rule > 0 ? (
              <Notice>
                {sessionsLabel(data.without_rule)} sem regra {data.without_rule === 1 ? "fica" : "ficam"} de fora.{" "}
                {data.can_manage ? (
                  <Link href={RULES_HREF} className="font-medium underline underline-offset-2">
                    Ajustar regras
                  </Link>
                ) : null}
              </Notice>
            ) : null}
            {data.without_value > 0 ? (
              <Notice>
                {sessionsLabel(data.without_value)} sem valor: o percentual dá zero. Informe o valor na agenda ou use uma
                regra de valor fixo.
              </Notice>
            ) : null}

            {data.open.length ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-medium text-muted-foreground">A fechar</h3>
                  {data.can_manage && data.open.length > 1 ? (
                    <Button size="sm" isLoading={generate.isPending} leftIcon={<FilePlus2 className="size-4" />} onClick={() => void run()}>
                      Gerar todos
                    </Button>
                  ) : null}
                </div>
                <ul className="mt-2 grid gap-2">
                  {data.open.map((item) => (
                    <li key={item.therapist} className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border p-3.5">
                      <Person name={item.therapist_name} detail={`${sessionsLabel(item.sessions)} · ${money(item.base)} em sessões`} />
                      <b className="font-medium tabular-nums">{money(item.amount)}</b>
                      {data.can_manage ? (
                        <Button size="sm" variant="outline" disabled={generate.isPending} onClick={() => void run(item.therapist)}>
                          {drafts.some((row) => row.therapist === item.therapist) ? "Incluir no rascunho" : "Gerar rascunho"}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {data.closings.length ? (
              <div>
                <h3 className="text-[13px] font-medium text-muted-foreground">Fechamentos</h3>
                <ul className="mt-2 grid gap-2">
                  {[...drafts, ...confirmed].map((item) => {
                    const status = CLOSING_STATUS[item.expense_status || "draft"] ?? CLOSING_STATUS.draft;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => setOpened(item.id)}
                          className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-border p-3.5 text-left transition hover:border-primary/40 hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Person
                            name={item.therapist_name}
                            detail={
                              item.status === "draft"
                                ? `${sessionsLabel(item.sessions)} · confira e confirme`
                                : `${sessionsLabel(item.sessions)}${item.due_date ? ` · vence em ${item.due_date.split("-").reverse().join("/")}` : ""}`
                            }
                          />
                          <span className={cn("rounded-full px-2.5 py-0.5 text-xs", status.className)}>{status.label}</span>
                          <b className="font-medium tabular-nums">{money(item.total)}</b>
                          <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}

            {!data.open.length && !data.closings.length ? (
              <EmptyState
                icon={<HandCoins className="size-8" />}
                title="Nada a fechar neste mês"
                description={
                  data.own_only
                    ? "Quando a clínica confirmar o seu repasse, ele aparece aqui."
                    : "As sessões marcadas como realizadas aparecem aqui."
                }
              />
            ) : null}
          </div>
        )}
      </div>
      {opened !== null ? (
        <PayoutClosingModal id={opened} canManage={data?.can_manage ?? false} money={money} onClose={() => setOpened(null)} />
      ) : null}
    </section>
  );
}

const stepButton =
  "grid size-9 place-items-center rounded-full text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

function Person({ name, detail }: { name: string; detail: string }) {
  return (
    <span className="min-w-0 flex-1 basis-48">
      <span className="block truncate text-sm font-medium">{name}</span>
      <span className="block text-xs text-muted-foreground">{detail}</span>
    </span>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
