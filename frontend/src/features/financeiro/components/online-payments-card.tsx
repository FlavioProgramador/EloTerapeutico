"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Link2, PlugZap, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useOrganization } from "@/contexts/organization";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { roleCan } from "@/features/organizations/capabilities";

import {
  useConnectPaymentGateway,
  useDisconnectPaymentGateway,
  usePaymentGateway,
  type PaymentGateway,
} from "../hooks/use-online-payments";

const PANEL_URL = "https://www.mercadopago.com.br/developers/panel/app";

/** Faixa acima de "A receber": estado do recebimento online e atalho para configurar. */
export function OnlinePaymentsCard() {
  const { activeMembership } = useOrganization();
  const gateway = usePaymentGateway();
  const [open, setOpen] = useState(false);
  const canManage = roleCan(activeMembership?.role, "organization.manage_settings");

  if (gateway.isLoading) {
    return <div className="h-[68px] animate-pulse rounded-2xl bg-muted" aria-busy="true" aria-label="Carregando recebimento online" />;
  }
  if (gateway.isError || !gateway.data) return null;

  const data = gateway.data;
  return (
    <section
      aria-labelledby="online-payments-title"
      className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3.5"
    >
      <span
        className={
          data.connected
            ? "grid size-10 shrink-0 place-items-center rounded-xl bg-success-soft text-success"
            : "grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-muted-foreground"
        }
      >
        {data.connected ? <ShieldCheck className="h-5 w-5" aria-hidden="true" /> : <PlugZap className="h-5 w-5" aria-hidden="true" />}
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="online-payments-title" className="text-sm font-medium">
          {data.connected ? "Recebimento online ativo" : "Receba por Pix e cartão"}
        </h2>
        <p className="text-xs text-muted-foreground">
          {data.connected
            ? `Mercado Pago · ${data.account_label}. Use “Link de pagamento” no menu de uma cobrança.`
            : "Conecte a conta Mercado Pago da clínica e envie ao paciente um link para pagar a sessão. A baixa é automática."}
        </p>
      </div>
      {canManage ? (
        <Button size="sm" variant={data.connected ? "outline" : "primary"} onClick={() => setOpen(true)}>
          {data.connected ? "Configurar" : "Conectar Mercado Pago"}
        </Button>
      ) : !data.connected ? (
        <p className="text-xs text-muted-foreground">Peça à pessoa responsável pela clínica para conectar.</p>
      ) : null}
      {open && <ConnectModal gateway={data} onClose={() => setOpen(false)} />}
    </section>
  );
}

function ConnectModal({ gateway, onClose }: { gateway: PaymentGateway; onClose: () => void }) {
  const connect = useConnectPaymentGateway();
  const disconnect = useDisconnectPaymentGateway();
  const confirm = useConfirm();
  const [accessToken, setAccessToken] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!gateway.connected && !accessToken.trim()) {
      setError("Cole o Access Token da conta Mercado Pago.");
      return;
    }
    const payload: { access_token?: string; webhook_secret?: string } = {};
    if (accessToken.trim()) payload.access_token = accessToken.trim();
    if (webhookSecret.trim()) payload.webhook_secret = webhookSecret.trim();
    try {
      await connect.mutateAsync(payload);
      setAccessToken("");
      setWebhookSecret("");
    } catch (err) {
      setError(getPublicErrorMessage(err, "Não foi possível conectar a conta."));
    }
  }

  async function remove() {
    const ok = await confirm({
      title: "Desconectar o Mercado Pago?",
      description: "Os links de pagamento já enviados deixam de abrir o checkout. Cobranças já pagas não mudam.",
      confirmLabel: "Desconectar",
    });
    if (ok) disconnect.mutate(undefined, { onSuccess: onClose });
  }

  return (
    <Modal isOpen onClose={onClose} title="Recebimento online" description="Mercado Pago · Checkout Pro (Pix e cartão)" className="max-w-lg">
      <form onSubmit={save} className="grid gap-4">
        <ol className="grid gap-1.5 rounded-xl bg-secondary/50 p-3.5 text-[13px] text-muted-foreground">
          <li>
            1. Abra o{" "}
            <a href={PANEL_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
              painel de desenvolvedor do Mercado Pago <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>{" "}
            com a conta que vai receber e crie uma aplicação (Checkout Pro).
          </li>
          <li>2. Em Credenciais de produção, copie o Access Token (começa com APP_USR-).</li>
          <li>3. Cole abaixo. O dinheiro cai direto nessa conta; o Elo não toca no valor.</li>
        </ol>

        {gateway.connected && (
          <p className="inline-flex items-center gap-1.5 text-[13px] text-success">
            <Check className="h-4 w-4" aria-hidden="true" /> Conectado a {gateway.account_label}. Para trocar de conta, cole outro token.
          </p>
        )}

        <Input
          label="Access Token"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={accessToken}
          onChange={(event) => setAccessToken(event.target.value)}
          placeholder={gateway.connected ? "Guardado com segurança (deixe vazio para manter)" : "APP_USR-…"}
          hint="Fica criptografado e nunca é mostrado de novo."
        />

        <WebhookSection gateway={gateway} />

        <Input
          label="Assinatura secreta do webhook (opcional)"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={webhookSecret}
          onChange={(event) => setWebhookSecret(event.target.value)}
          placeholder={gateway.has_webhook_secret ? "Guardada (deixe vazio para manter)" : "Do painel: Webhooks → Assinatura secreta"}
          hint="Com ela, avisos falsos são recusados. Sem ela, o Elo confere cada pagamento direto no Mercado Pago."
        />

        {error && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          {gateway.connected ? (
            <Button type="button" variant="ghost" onClick={() => void remove()} isLoading={disconnect.isPending}>
              Desconectar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Fechar
            </Button>
            <Button type="submit" isLoading={connect.isPending}>
              {gateway.connected ? "Salvar" : "Conectar"}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function WebhookSection({ gateway }: { gateway: PaymentGateway }) {
  const [copied, setCopied] = useState(false);
  if (!gateway.connected) return null;
  if (!gateway.webhook_url) {
    return (
      <p className="rounded-xl border border-dashed border-border p-3 text-[13px] text-muted-foreground">
        Este servidor ainda não tem endereço público para avisos automáticos. O pagamento é confirmado quando o paciente
        volta do Mercado Pago ou quando você usa &ldquo;Conferir pagamento&rdquo; na cobrança.
      </p>
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(gateway.webhook_url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o endereço e copie manualmente.");
    }
  }
  return (
    <div className="grid gap-1.5">
      <p className="text-sm font-medium">URL de notificações (webhook)</p>
      <p className="text-xs text-muted-foreground">
        No painel do Mercado Pago, em Webhooks, cole esta URL e marque o evento &ldquo;Pagamentos&rdquo;. Assim a baixa
        acontece na hora, mesmo se o paciente fechar a página.
      </p>
      <div className="flex items-center gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2">
        <Link2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <code className="min-w-0 flex-1 truncate text-xs">{gateway.webhook_url}</code>
        <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
          {copied ? "Copiada" : "Copiar"}
        </button>
      </div>
    </div>
  );
}
