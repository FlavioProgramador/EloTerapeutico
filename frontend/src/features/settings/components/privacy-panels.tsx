"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Link2Off, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PROVIDER_LOGOS } from "@/features/auth/components/social-login";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

const card = "rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6";
const inputClass =
  "h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm outline-none transition focus:border-brand focus:ring-4 focus:ring-brand/15";
const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });

interface ConnectedAccount {
  provider: string;
  provider_name: string;
  email: string;
  created_at: string;
  last_login_at: string | null;
}

/** Logins com Google/Microsoft ligados à conta, com opção de desconectar. */
export function ConnectedAccountsPanel() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["auth", "social-accounts"],
    queryFn: () =>
      api
        .get<{ accounts: ConnectedAccount[]; has_password: boolean }>("auth/social-accounts/")
        .then((response) => response.data),
  });
  const unlink = useMutation({
    mutationFn: (provider: string) => api.delete(`auth/social-accounts/${provider}/`),
    onSuccess: async () => {
      toast.success("Conta desconectada.");
      await queryClient.invalidateQueries({ queryKey: ["auth", "social-accounts"] });
    },
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível desconectar.")),
  });

  const accounts = query.data?.accounts ?? [];
  return (
    <section className={card} aria-labelledby="connected-title">
      <h2 id="connected-title" className="text-lg font-bold text-foreground">
        Logins conectados
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        Contas do Google ou da Microsoft que entram direto no Elo. Para conectar uma, saia e use o botão do provedor na
        tela de entrada com o mesmo e-mail.
      </p>
      <div className="mt-5">
        {query.isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : query.isError ? (
          <p className="text-sm text-danger">Não foi possível carregar os logins conectados.</p>
        ) : accounts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
            Nenhum login conectado. Você entra com e-mail e senha.
          </p>
        ) : (
          <ul className="grid gap-2">
            {accounts.map((account) => {
              const Logo = PROVIDER_LOGOS[account.provider];
              return (
                <li key={account.provider} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-4">
                  <span className="grid size-9 place-items-center rounded-full border border-border bg-background">
                    {Logo ? <Logo /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm font-semibold">{account.provider_name}</b>
                    <span className="block truncate text-xs text-muted-foreground">
                      {account.email} · conectado em {dateFormat.format(new Date(account.created_at))}
                    </span>
                  </span>
                  <Button
                    variant="outline"
                    leftIcon={<Link2Off className="h-4 w-4" />}
                    isLoading={unlink.isPending && unlink.variables === account.provider}
                    onClick={() => unlink.mutate(account.provider)}
                  >
                    Desconectar
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {query.data && !query.data.has_password && accounts.length > 0 ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Sua conta não tem senha. Para poder desconectar o último login, crie uma em “Esqueci minha senha”.
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** Direitos do titular: baixar os dados da conta e pedir a exclusão. */
export function PrivacyPanel() {
  const queryClient = useQueryClient();
  // Mesma consulta do painel de logins: diz se a conta tem senha local.
  const accounts = useQuery({
    queryKey: ["auth", "social-accounts"],
    queryFn: () =>
      api
        .get<{ accounts: ConnectedAccount[]; has_password: boolean }>("auth/social-accounts/")
        .then((response) => response.data),
  });
  const requiresPassword = accounts.data?.has_password ?? true;
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const deletion = useQuery({
    queryKey: ["auth", "deletion-request"],
    queryFn: () =>
      api
        .get<{ pending: boolean; requested_at: string | null }>("auth/me/deletion-request/")
        .then((response) => response.data),
  });
  const exportData = useMutation({
    mutationFn: () => api.get<Blob>("auth/me/export/", { responseType: "blob" }).then((response) => response.data),
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `elo-meus-dados-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    },
    onError: (caught) => toast.error(getPublicErrorMessage(caught, "Não foi possível gerar o arquivo agora.")),
  });
  const request = useMutation({
    mutationFn: () => api.post("auth/me/deletion-request/", { password, reason }),
    onSuccess: async () => {
      setAsking(false);
      setPassword("");
      setReason("");
      setError(null);
      toast.success("Pedido enviado. Você recebe a resposta por e-mail.");
      await queryClient.invalidateQueries({ queryKey: ["auth", "deletion-request"] });
    },
    onError: (caught) => setError(getPublicErrorMessage(caught, "Não foi possível enviar o pedido.")),
  });
  const cancel = useMutation({
    mutationFn: () => api.delete("auth/me/deletion-request/"),
    onSuccess: async () => {
      toast.success("Pedido cancelado.");
      await queryClient.invalidateQueries({ queryKey: ["auth", "deletion-request"] });
    },
    onError: (caught) => toast.error(getPublicErrorMessage(caught, "Não foi possível cancelar.")),
  });

  return (
    <section className={card} aria-labelledby="privacy-title">
      <h2 id="privacy-title" className="text-lg font-bold text-foreground">
        Seus dados
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        Baixe uma cópia dos dados da sua conta ou peça a exclusão. Prontuários e cadastros de pacientes ficam com o
        consultório e seguem o prazo legal de guarda.
      </p>

      <div className="mt-5 grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
          <span className="text-sm">
            <b className="block font-semibold">Baixar meus dados</b>
            <span className="text-muted-foreground">Perfil, acessos, consentimentos e vínculos, em JSON.</span>
          </span>
          <Button variant="outline" leftIcon={<Download className="h-4 w-4" />} isLoading={exportData.isPending} onClick={() => exportData.mutate()}>
            Baixar
          </Button>
        </div>

        <div className="rounded-xl border border-danger/25 p-4">
          {deletion.data?.pending ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span>
                <b className="block font-semibold">Pedido de exclusão em análise</b>
                <span className="text-muted-foreground">
                  Enviado em {deletion.data.requested_at ? dateFormat.format(new Date(deletion.data.requested_at)) : "—"}.
                  Enquanto isso, a conta continua funcionando.
                </span>
              </span>
              <Button variant="ghost" isLoading={cancel.isPending} onClick={() => cancel.mutate()}>
                Cancelar pedido
              </Button>
            </div>
          ) : asking ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                request.mutate();
              }}
            >
              <p className="text-sm text-muted-foreground">
                O pedido vai para o responsável pelos dados. Antes de excluir, ele confere se há pacientes para transferir
                e prontuários sob guarda.
              </p>
              {requiresPassword ? (
                <label className="grid gap-1.5 text-sm">
                  <span className="font-medium text-foreground/80">Confirme sua senha</span>
                  <input type="password" autoComplete="current-password" className={inputClass} value={password} onChange={(event) => setPassword(event.target.value)} />
                </label>
              ) : null}
              <label className="grid gap-1.5 text-sm">
                <span className="font-medium text-foreground/80">
                  Motivo <span className="font-normal text-muted-foreground">(opcional)</span>
                </span>
                <textarea className={`${inputClass} h-20 py-2.5`} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
              </label>
              {error && <p className="text-sm text-danger">{error}</p>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="outline" className="border-danger/40 text-danger" isLoading={request.isPending} disabled={requiresPassword && !password}>
                  Enviar pedido de exclusão
                </Button>
                <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                  Voltar
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span>
                <b className="block font-semibold">Excluir minha conta</b>
                <span className="text-muted-foreground">Abre um pedido; nada é apagado na hora.</span>
              </span>
              <Button variant="ghost" className="text-danger" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setAsking(true)}>
                Pedir exclusão
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
