"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Download, ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useReceitaSaude, useUpdateReceitaSaude } from "@/features/settings/fiscal";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { useCarneLeaoPreview, useConfirmCarneLeao, useDownloadCarneLeao } from "../hooks/use-receipts";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function previousMonth() {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** Arquivo do mês para "Importar Escrituração" no Carnê-Leão Web, que emite os recibos do Receita Saúde. */
export function CarneLeaoModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [month, setMonth] = useState(previousMonth);
  // Cobranças do último arquivo baixado: só elas podem ser confirmadas.
  const [downloaded, setDownloaded] = useState<{ month: string; transactions: number[] } | null>(null);
  const receita = useReceitaSaude(open);
  const update = useUpdateReceitaSaude();
  const occupation = receita.data?.occupation ?? "";
  const preview = useCarneLeaoPreview(month, occupation, open && Boolean(occupation));
  const confirm = useConfirmCarneLeao();
  const download = useDownloadCarneLeao();
  if (!open) return null;

  const data = preview.data;
  return createPortal(
    <Modal
      isOpen
      onClose={onClose}
      title="Carnê-Leão · Receita Saúde"
      description="Seus pagamentos recebidos no mês, no formato de importação da Receita."
      className="max-w-xl"
    >
      <div className="grid gap-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="font-medium">
            Mês
            <input
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
              className={cn("mt-1.5", fieldControlClass)}
            />
          </label>
          <label className="font-medium">
            Sua ocupação
            <select
              value={occupation}
              disabled={!occupation || update.isPending}
              onChange={(event) =>
                update.mutate(
                  { occupation: event.target.value },
                  { onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar.")) },
                )
              }
              className={cn("mt-1.5", fieldControlClass)}
            >
              {(receita.data?.occupations ?? [{ code: "255", label: "Psicólogo" }]).map((item) => (
                <option key={item.code} value={item.code}>
                  {item.code} · {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {receita.isError ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-danger">
            {getPublicErrorMessage(receita.error, "Não foi possível abrir o Receita Saúde.")}
          </p>
        ) : preview.isLoading || receita.isLoading ? (
          <div className="h-24 animate-pulse rounded-xl bg-muted" aria-busy="true" aria-label="Conferindo o mês" />
        ) : preview.isError || !data ? (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-danger">
            Não foi possível conferir o mês.{" "}
            <button type="button" className="font-medium underline" onClick={() => preview.refetch()}>
              Tentar de novo
            </button>
          </p>
        ) : (
          <>
            <div className="rounded-xl border border-border bg-background/60 px-4 py-3">
              <p className="inline-flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                {data.lines} pagamento(s) · {money.format(Number(data.total))}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Cada linha vira um recibo do Receita Saúde em seu nome ao importar. Só entram pagamentos que você
                recebeu como profissional.
              </p>
              {data.with_invoice || data.confirmed ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Fora do arquivo:{" "}
                  {[
                    data.confirmed ? `${data.confirmed} já com recibo` : "",
                    data.with_invoice ? `${data.with_invoice} com nota fiscal` : "",
                  ]
                    .filter(Boolean)
                    .join(" e ")}
                  .
                </p>
              ) : null}
            </div>

            {data.blocking.length ? (
              <ul role="alert" className="grid gap-1 rounded-xl bg-danger-soft px-4 py-3 text-danger">
                {data.blocking.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}

            {data.skipped.length ? (
              <div className="rounded-xl bg-warning-soft px-4 py-3 text-warning">
                <p className="inline-flex items-center gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" /> {data.skipped.length} pagamento(s) ficam de
                  fora
                </p>
                <ul className="mt-1.5 grid gap-1 text-xs">
                  {data.skipped.map((item) => (
                    <li key={item.transaction_id}>
                      {item.patient} · {money.format(Number(item.amount))}: {item.problem}
                    </li>
                  ))}
                </ul>
                <p className="mt-1.5 text-xs">Resolva o que falta e confira de novo.</p>
              </div>
            ) : null}
          </>
        )}

        <ol className="list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
          <li>Baixe o arquivo do mês.</li>
          <li>
            No Carnê-Leão Web, entre com o seu CPF, abra Escrituração → Importar Escrituração e escolha o arquivo.
          </li>
          <li>Confira a análise da Receita antes de confirmar: a importação soma aos lançamentos que já existem.</li>
        </ol>

        {downloaded && downloaded.month === month && downloaded.transactions.length ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
            <p className="min-w-0 flex-1 basis-60 text-xs">
              Depois de importar, confirme aqui. As cobranças ficam com recibo e não entram no próximo arquivo.
            </p>
            <Button
              size="sm"
              variant="outline"
              isLoading={confirm.isPending}
              onClick={() => confirm.mutate(downloaded, { onSuccess: () => setDownloaded(null) })}
            >
              Já importei
            </Button>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <a
            href="https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/pagamento/carne-leao"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Carnê-Leão na Receita
          </a>
          <Button
            onClick={() =>
              download.mutate(
                { month, occupation },
                { onSuccess: () => setDownloaded({ month, transactions: data?.transactions ?? [] }) },
              )
            }
            disabled={!data?.can_download}
            isLoading={download.isPending}
            leftIcon={<Download className="h-4 w-4" />}
          >
            Baixar arquivo
          </Button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
