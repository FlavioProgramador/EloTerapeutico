"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useOrganization } from "@/contexts/organization";
import { can } from "@/features/organizations/capabilities";
import { api } from "@/lib/api";
import type { SignatureDrawing } from "@/lib/signature-drawing";

export interface MySignature {
  has_signature: boolean;
  /** Data URI do PNG. */
  image: string;
  updated_at: string | null;
}

const PATH = "documents/my-signature/";

/** Assinatura do próprio profissional na clínica ativa. Quem não emite documentos não consulta. */
export function useMySignature() {
  const { activeMembership } = useOrganization();
  const client = useQueryClient();
  const allowed = can(activeMembership, "documents.manage");
  const key = ["documents", "my-signature", activeMembership?.organization];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<MySignature>(PATH)).data,
    enabled: allowed,
  });
  const store = (data: MySignature) => client.setQueryData(key, data);
  const save = useMutation({
    mutationFn: async (input: SignatureDrawing | File) => {
      if (!(input instanceof File)) return (await api.put<MySignature>(PATH, input)).data;
      const form = new FormData();
      form.append("file", input);
      return (await api.put<MySignature>(PATH, form)).data;
    },
    onSuccess: store,
  });
  const remove = useMutation({
    mutationFn: async () => (await api.delete<MySignature>(PATH)).data,
    onSuccess: store,
  });
  /** Ainda não dá para saber se há assinatura cadastrada. */
  const loading = allowed && query.isPending;
  return { allowed, loading, query, save, remove };
}
