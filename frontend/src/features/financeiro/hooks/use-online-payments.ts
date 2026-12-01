"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { QUERY_KEYS } from "@/constants";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { isMercadoPagoUrl, tokenFromLink } from "../payment-checkout";

/** Conta Mercado Pago da organização. O Access Token nunca volta do servidor. */
export interface PaymentGateway {
  provider: "mercadopago";
  connected: boolean;
  account_label: string;
  /** Vazio quando o servidor não tem endereço público (BACKEND_PUBLIC_URL). */
  webhook_url: string;
  has_webhook_secret: boolean;
  connected_at: string | null;
}

export interface PaymentLinkResult {
  link: string;
  expires_at: string;
  email_sent: boolean;
  patient_phone: string;
  amount: string;
}

const GATEWAY_KEY = ["financeiro", "payment-gateway"] as const;

export function usePaymentGateway(enabled = true) {
  return useQuery({
    queryKey: GATEWAY_KEY,
    queryFn: async () => (await api.get<PaymentGateway>("finances/payment-gateway/")).data,
    enabled,
    staleTime: 60_000,
  });
}

export function useConnectPaymentGateway() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { access_token?: string; webhook_secret?: string }) =>
      (await api.put<PaymentGateway>("finances/payment-gateway/", payload)).data,
    onSuccess: (data) => {
      queryClient.setQueryData(GATEWAY_KEY, data);
      toast.success("Conta Mercado Pago conectada.");
    },
  });
}

export function useDisconnectPaymentGateway() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.delete<PaymentGateway>("finances/payment-gateway/")).data,
    onSuccess: (data) => {
      queryClient.setQueryData(GATEWAY_KEY, data);
      toast.success("Conta desconectada. Os links já enviados deixam de funcionar.");
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível desconectar a conta.")),
  });
}

export function useIssuePaymentLink() {
  return useMutation({
    mutationFn: async (transactionId: number) =>
      (await api.post<PaymentLinkResult>(`finances/${transactionId}/payment-link/`)).data,
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível gerar o link de pagamento.")),
  });
}

/** Checkout do Mercado Pago a partir do link já gerado (o mesmo que o paciente abre). */
export async function checkoutUrlFor(link: string): Promise<string> {
  const token = tokenFromLink(link);
  if (!token) throw new Error("invalid_link");
  // Pelo BFF, como a página pública do paciente.
  const response = await fetch(`/api/backend/public/communications/actions/${encodeURIComponent(token)}/pay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const data = (await response.json()) as { checkout_url?: string };
  if (!response.ok || !data.checkout_url || !isMercadoPagoUrl(data.checkout_url)) throw new Error("checkout_unavailable");
  return data.checkout_url;
}

/** Conferência silenciosa (sem aviso de erro), usada enquanto o modal do link está aberto. */
export async function checkOnlinePayment(transactionId: number): Promise<string | undefined> {
  const { data } = await api.post<{ payment_status?: string }>(`finances/${transactionId}/payment-sync/`);
  return data?.payment_status;
}

/** Confere no Mercado Pago se o paciente já pagou (útil sem webhook). */
export function useSyncOnlinePayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (transactionId: number) => (await api.post(`finances/${transactionId}/payment-sync/`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.transactions });
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.transactionsSummary });
      queryClient.invalidateQueries({ queryKey: ["financeiro"] });
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível conferir o pagamento agora.")),
  });
}
