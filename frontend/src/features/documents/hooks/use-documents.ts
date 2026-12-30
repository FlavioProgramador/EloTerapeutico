"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { extractApiError } from "@/lib/utils";
import { documentsService } from "../services/documents.service";
import type {
  DocumentFilters,
  DocumentTemplatePayload,
  EvolutionTemplatePayload,
  SignerRole,
} from "../types";

const keys = {
  templates: (filters?: DocumentFilters) =>
    ["documents", "templates", filters] as const,
  library: (filters?: DocumentFilters) =>
    ["documents", "library", filters] as const,
  generated: (filters?: DocumentFilters) =>
    ["documents", "generated", filters] as const,
  placeholders: ["documents", "placeholders"] as const,
  evolution: (filters?: Record<string, string | undefined>) =>
    ["documents", "evolution-templates", filters] as const,
};

export function useDocumentTemplates(filters?: DocumentFilters) {
  return useQuery({
    queryKey: keys.templates(filters),
    queryFn: () => documentsService.listTemplates(filters),
  });
}

export function useDocumentLibrary(filters?: DocumentFilters) {
  return useQuery({
    queryKey: keys.library(filters),
    queryFn: () => documentsService.listLibrary(filters),
  });
}

export function useGeneratedDocuments(filters?: DocumentFilters, enabled = true) {
  return useQuery({
    queryKey: keys.generated(filters),
    queryFn: () => documentsService.listGenerated(filters),
    enabled,
  });
}

export function usePlaceholders() {
  return useQuery({
    queryKey: keys.placeholders,
    queryFn: documentsService.placeholders,
  });
}

export function useEvolutionTemplates(
  filters?: Record<string, string | undefined>,
) {
  return useQuery({
    queryKey: keys.evolution(filters),
    queryFn: () => documentsService.listEvolutionTemplates(filters),
  });
}

function useDocumentMutation<TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  successMessage: string,
  invalidate: (queryClient: ReturnType<typeof useQueryClient>) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      invalidate(queryClient);
      toast.success(successMessage);
    },
    onError: (error) => toast.error(extractApiError(error)),
  });
}

export function useCreateDocumentTemplate() {
  return useDocumentMutation<DocumentTemplatePayload, unknown>(
    documentsService.createTemplate,
    "Template criado com sucesso.",
    (client) =>
      client.invalidateQueries({ queryKey: ["documents", "templates"] }),
  );
}

export function useUpdateDocumentTemplate() {
  return useDocumentMutation<
    { publicId: string; payload: Partial<DocumentTemplatePayload> },
    unknown
  >(
    ({ publicId, payload }) =>
      documentsService.updateTemplate(publicId, payload),
    "Template atualizado com sucesso.",
    (client) =>
      client.invalidateQueries({ queryKey: ["documents", "templates"] }),
  );
}

export function useTemplateAction() {
  return useDocumentMutation<
    {
      publicId: string;
      action: "duplicate" | "archive" | "activate" | "deactivate";
    },
    unknown
  >(
    ({ publicId, action }) => documentsService.templateAction(publicId, action),
    "Template atualizado.",
    (client) =>
      client.invalidateQueries({ queryKey: ["documents", "templates"] }),
  );
}

export function useImportLibraryTemplate() {
  return useDocumentMutation<string, unknown>(
    documentsService.importLibraryTemplate,
    "Template importado para sua biblioteca.",
    (client) => {
      client.invalidateQueries({ queryKey: ["documents", "templates"] });
      client.invalidateQueries({ queryKey: ["documents", "library"] });
    },
  );
}

export function useCreateGeneratedDocument() {
  return useDocumentMutation<
    {
      template_public_id: string;
      patient_id: number;
      title?: string;
      local_emissao?: string;
      appointment_id?: number;
    },
    { public_id: string }
  >(
    documentsService.createGenerated,
    "Rascunho criado. Revise e gere o PDF.",
    (client) =>
      client.invalidateQueries({ queryKey: ["documents", "generated"] }),
  );
}

export function useGeneratedDocumentAction() {
  return useDocumentMutation<
    { publicId: string; action: "generate" | "archive" | "cancel"; include_signature?: boolean },
    unknown
  >(
    ({ publicId, action, ...payload }) =>
      documentsService.generatedAction(publicId, action, payload),
    "Documento atualizado.",
    (client) =>
      client.invalidateQueries({ queryKey: ["documents", "generated"] }),
  );
}

export function useCreateEvolutionTemplate() {
  return useDocumentMutation<EvolutionTemplatePayload, unknown>(
    documentsService.createEvolutionTemplate,
    "Template de evolução criado.",
    (client) =>
      client.invalidateQueries({
        queryKey: ["documents", "evolution-templates"],
      }),
  );
}

export function useUpdateEvolutionTemplate() {
  return useDocumentMutation<
    { id: number; payload: Partial<EvolutionTemplatePayload> },
    unknown
  >(
    ({ id, payload }) => documentsService.updateEvolutionTemplate(id, payload),
    "Template de evolução atualizado.",
    (client) =>
      client.invalidateQueries({
        queryKey: ["documents", "evolution-templates"],
      }),
  );
}

export function useEvolutionTemplateAction() {
  return useDocumentMutation<
    { id: number; action: "duplicate" | "activate" | "deactivate" | "archive" },
    unknown
  >(
    ({ id, action }) => documentsService.evolutionTemplateAction(id, action),
    "Template de evolução atualizado.",
    (client) =>
      client.invalidateQueries({
        queryKey: ["documents", "evolution-templates"],
      }),
  );
}

export function useSendGeneratedByEmail() {
  return useDocumentMutation<string, void>(
    documentsService.sendGeneratedByEmail,
    "Documento enviado por e-mail.",
    (client) =>
      client.invalidateQueries({ queryKey: ["documents", "generated"] }),
  );
}

/** Envio em lote: um aviso só, com o que foi e o que ficou de fora (e por quê). */
export function useSendGeneratedBatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: documentsService.sendGeneratedBatch,
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["documents", "generated"] });
      const sent = result.sent.length;
      const sentLabel =
        sent === 1 ? "1 documento enviado por e-mail." : `${sent} documentos enviados por e-mail.`;
      if (!result.skipped.length) {
        toast.success(sentLabel);
        return;
      }
      const description = result.skipped
        .slice(0, 3)
        .map((item) => (item.title ? `${item.title}: ${item.reason}` : item.reason))
        .join(" ");
      const rest = result.skipped.length > 3 ? ` E mais ${result.skipped.length - 3}.` : "";
      const notSent =
        result.skipped.length === 1 ? "1 não foi enviado." : `${result.skipped.length} não foram enviados.`;
      (sent ? toast.warning : toast.error)(sent ? `${sentLabel} ${notSent}` : notSent, {
        description: description + rest,
      });
    },
    onError: (error) => toast.error(extractApiError(error)),
  });
}

export function useShareGeneratedLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (publicId: string) => {
      const { url, hours } = await documentsService.shareGeneratedLink(publicId);
      await navigator.clipboard.writeText(url);
      return hours;
    },
    onSuccess: (hours) => {
      queryClient.invalidateQueries({ queryKey: ["documents", "generated"] });
      toast.success(`Link copiado. Vale ${hours} horas.`);
    },
    onError: (error) => toast.error(extractApiError(error)),
  });
}

/** Pede a assinatura por e-mail ou copia o link. O erro volta para o diálogo mostrar. */
export function useRequestSignature() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      publicId,
      ...payload
    }: {
      publicId: string;
      signer?: SignerRole;
      send_email: boolean;
    }) => {
      const result = await documentsService.requestSignature(publicId, payload);
      if (!result.email_sent) await navigator.clipboard.writeText(result.url);
      return result;
    },
    onSuccess: (result) =>
      toast.success(
        result.email_sent
          ? "Pedido de assinatura enviado por e-mail."
          : `Link de assinatura copiado. Vale ${result.days} dias.`,
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["documents", "generated"] }),
  });
}

export function useCancelSignature() {
  return useDocumentMutation<string, void>(
    documentsService.cancelSignature,
    "Pedido de assinatura cancelado.",
    (client) => client.invalidateQueries({ queryKey: ["documents", "generated"] }),
  );
}
