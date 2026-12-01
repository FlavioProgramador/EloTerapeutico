"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { saveBlob } from "@/lib/save-blob";

/** Recibo em PDF da cobrança paga (o mesmo número a cada download). */
export function useDownloadReceipt() {
  return useMutation({
    mutationFn: async (transactionId: number) => {
      const response = await api.post<Blob>(`finances/${transactionId}/receipt/`, {}, { responseType: "blob" });
      // O número vem no nome do arquivo (Content-Disposition), que o BFF repassa.
      const disposition = String(response.headers["content-disposition"] ?? "");
      const filename = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? `recibo-${transactionId}.pdf`;
      saveBlob(response.data, filename);
      return filename.replace(/^recibo-/, "").replace(/\.pdf$/, "");
    },
    onSuccess: (number) => toast.success(`Recibo ${number} baixado.`),
    onError: async (error: unknown) => {
      // Erro vem como Blob (responseType): lê a mensagem do servidor.
      const data = (error as { response?: { data?: Blob } })?.response?.data;
      if (data instanceof Blob) {
        try {
          const parsed = JSON.parse(await data.text()) as { detail?: string };
          if (parsed.detail) return toast.error(parsed.detail);
        } catch {
          // segue para a mensagem padrão
        }
      }
      toast.error(getPublicErrorMessage(error, "Não foi possível gerar o recibo."));
    },
  });
}

export interface CarneLeaoPreview {
  month: string;
  occupations: Array<{ code: string; label: string }>;
  lines: number;
  total: string;
  blocking: string[];
  skipped: Array<{ transaction_id: number; patient: string; amount: string; problem: string }>;
  /** Cobranças do arquivo, para confirmar depois da importação. */
  transactions: number[];
  with_invoice: number;
  confirmed: number;
  can_download: boolean;
}

export function useCarneLeaoPreview(month: string, occupation: string, enabled: boolean) {
  return useQuery({
    queryKey: ["financeiro", "carne-leao", month, occupation],
    queryFn: async () =>
      (await api.get<CarneLeaoPreview>("finances/carne-leao/", { params: { month, occupation } })).data,
    enabled: enabled && /^\d{4}-\d{2}$/.test(month),
  });
}

export function useDownloadCarneLeao() {
  return useMutation({
    mutationFn: async ({ month, occupation }: { month: string; occupation: string }) => {
      const response = await api.get<Blob>("finances/carne-leao/file/", {
        params: { month, occupation },
        responseType: "blob",
      });
      saveBlob(response.data, `carne-leao-${month}.csv`);
    },
    onSuccess: () => toast.success("Arquivo do Carnê-Leão baixado."),
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível gerar o arquivo.")),
  });
}

/** A pessoa já importou no Carnê-Leão: as cobranças passam a ter recibo. */
export function useConfirmCarneLeao() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { month: string; transactions: number[] }) =>
      (await api.post<{ confirmed: number }>("finances/carne-leao/confirm/", payload)).data,
    onSuccess: ({ confirmed }) => {
      toast.success(confirmed === 1 ? "1 recibo registrado." : `${confirmed} recibos registrados.`);
      void client.invalidateQueries({ queryKey: ["financeiro", "carne-leao"] });
      void client.invalidateQueries({ queryKey: ["financeiro", "invoices"] });
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível registrar.")),
  });
}
