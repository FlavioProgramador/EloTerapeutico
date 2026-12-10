"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Inbox, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SegmentedTabs } from "@/components/ui/segmented-tabs";
import { SkeletonText } from "@/components/ui/skeleton";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

import { type FormResponseRow, useFormResponses } from "../form-responses";
import { initials, responseDetail, type ResponseTab } from "../responses-format";
import { ResponseReader, WaitingActions } from "./response-reader";

const TAB_LABELS: Record<ResponseTab, string> = { new: "Novas", reviewed: "Revisadas", waiting: "Aguardando" };
const EMPTY: Record<ResponseTab, string> = {
  new: "Nenhuma resposta nova. Quando um paciente responder, ela aparece aqui.",
  reviewed: "Nenhuma resposta revisada ainda.",
  waiting: "Ninguém está com este formulário pendente.",
};

/** Painel lateral com os envios de um formulário: novas, revisadas e aguardando. */
export function FormResponsesDrawer({
  form,
  initialTab,
  canSend,
  onClose,
}: {
  form: { id: number; name: string };
  initialTab: ResponseTab;
  canSend: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<ResponseTab>(initialTab);
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<number | null>(null);
  const query = useFormResponses(form.id, tab, page);
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  function changeTab(next: ResponseTab) {
    setTab(next);
    setPage(1);
    setOpenId(null);
  }

  const data = query.data;
  const counts = data?.counts;
  const rows = data?.results ?? [];
  const opened = rows.find((row) => row.id === openId) ?? null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        className="flex-1 bg-background/55 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex h-full w-full max-w-[600px] flex-col gap-4 overflow-y-auto border-l border-border bg-card p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Respostas</p>
            <h2 id={titleId} className="truncate text-xl font-semibold tracking-tight">
              {data?.form.name ?? form.name}
            </h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Aparecem só os pacientes cujo prontuário você pode abrir.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar respostas"
            className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4.5" />
          </button>
        </div>

        <SegmentedTabs<ResponseTab>
          ariaLabel="Situação das respostas"
          variant="filter"
          size="sm"
          value={tab}
          onChange={changeTab}
          items={(["new", "reviewed", "waiting"] as const).map((id) => ({
            id,
            label: TAB_LABELS[id],
            count: counts ? counts[id] : null,
          }))}
        />

        {query.isLoading ? (
          <div aria-busy="true" aria-label="Carregando respostas" className="space-y-2">
            <SkeletonText className="h-14 rounded-xl" />
            <SkeletonText className="h-14 rounded-xl" />
          </div>
        ) : query.isError || !data ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4 text-sm">
            {getPublicErrorMessage(query.error, "Não foi possível carregar as respostas.")}
            <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-10 text-center">
            <Inbox className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="max-w-[40ch] text-sm text-muted-foreground">{EMPTY[tab]}</p>
          </div>
        ) : (
          <ul className="space-y-1" aria-busy={query.isFetching}>
            {rows.map((row) => (
              <ResponseItem
                key={row.id}
                row={row}
                tab={tab}
                open={row.id === openId}
                canSend={canSend}
                formId={form.id}
                onToggle={() => setOpenId((current) => (current === row.id ? null : row.id))}
              />
            ))}
          </ul>
        )}

        {data && (data.next || data.previous) ? (
          <div className="flex items-center justify-between text-[13px] text-muted-foreground">
            <span>
              Página {page} · {data.count} no total
            </span>
            <span className="flex gap-2">
              <Button size="sm" variant="outline" disabled={!data.previous} onClick={() => setPage((value) => value - 1)}>
                Anterior
              </Button>
              <Button size="sm" variant="outline" disabled={!data.next} onClick={() => setPage((value) => value + 1)}>
                Próxima
              </Button>
            </span>
          </div>
        ) : null}

        {opened && tab !== "waiting" ? (
          <ResponseReader
            key={opened.id}
            formId={form.id}
            formName={data?.form.name ?? form.name}
            row={opened}
            onReviewed={() => setOpenId(null)}
          />
        ) : null}
      </aside>
    </div>,
    document.body,
  );
}

function ResponseItem({
  row,
  tab,
  open,
  canSend,
  formId,
  onToggle,
}: {
  row: FormResponseRow;
  tab: ResponseTab;
  open: boolean;
  canSend: boolean;
  formId: number;
  onToggle: () => void;
}) {
  const name = row.patient?.name ?? "Paciente";
  const attention = row.attention.length > 0;
  const person = (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-full text-xs font-medium",
          tab === "waiting" ? "bg-warning-soft text-warning" : "bg-success-soft text-success",
        )}
      >
        {initials(name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block text-[12.5px] text-muted-foreground">{responseDetail(row, tab)}</span>
      </span>
    </>
  );

  if (tab === "waiting") {
    return (
      <li className="rounded-xl px-2.5 py-2.5">
        <div className="flex items-center gap-3">{person}</div>
        {canSend && row.patient ? (
          <div className="mt-2 pl-12">
            <WaitingActions formId={formId} patientId={row.patient.id} submissionId={row.id} patientName={name} />
          </div>
        ) : null}
      </li>
    );
  }
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-secondary/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          open && "bg-secondary/70",
        )}
      >
        {person}
        {row.score !== null ? (
          <span className="rounded-md bg-secondary px-2 py-0.5 text-xs tabular-nums">
            {row.score} pts · {row.score_band}
          </span>
        ) : null}
        {attention ? (
          <span className="rounded-full bg-danger-soft px-2.5 py-0.5 text-xs text-danger">Atenção</span>
        ) : tab === "new" ? (
          <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs text-success">Nova</span>
        ) : null}
      </button>
    </li>
  );
}
