"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";
import { fieldControlClass } from "@/lib/form-styles";

interface MfaStatus {
  enabled: boolean;
  confirmed_at: string | null;
  recovery_codes_remaining: number;
  requires_password: boolean;
}

interface SetupData {
  secret: string;
  otpauth_uri: string;
  qr_code: string;
}

const QUERY_KEY = ["auth", "mfa"] as const;
const inputClass = fieldControlClass;

function SmallField({
  label,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium text-foreground/80">{label}</span>
      <input className={cn(inputClass, className)} {...props} />
    </label>
  );
}

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const text = `Códigos de recuperação do Elo Terapêutico\nCada código vale uma vez.\n\n${codes.join("\n")}\n`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Códigos copiados.");
    } catch {
      toast.error("Não foi possível copiar. Selecione e copie manualmente.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "elo-codigos-de-recuperacao.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="grid gap-4">
      <div className="rounded-xl border border-warning/25 bg-warning-soft px-4 py-3 text-sm text-warning">
        Guarde estes códigos num lugar seguro. Eles aparecem só agora e servem para entrar se você perder o celular.
      </div>
      <ol className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-secondary/50 p-4 font-mono text-sm sm:grid-cols-5">
        {codes.map((code) => (
          <li key={code} className="select-all">
            {code}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={copy} leftIcon={<Copy className="h-4 w-4" />}>
          Copiar
        </Button>
        <Button variant="outline" onClick={download} leftIcon={<Download className="h-4 w-4" />}>
          Baixar .txt
        </Button>
        <label className="ml-auto inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />
          Guardei os códigos
        </label>
        <Button disabled={!saved} onClick={onDone}>
          Concluir
        </Button>
      </div>
    </div>
  );
}

/** Ativar, gerenciar e desativar a verificação em duas etapas. */
export function TwoFactorPanel({ onActivated }: { /** Depois de ativar e guardar os códigos. */ onActivated?: () => void }) {
  const queryClient = useQueryClient();
  const status = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => api.get<MfaStatus>("auth/mfa/").then((response) => response.data),
  });
  const [mode, setMode] = useState<"idle" | "password" | "scan" | "codes" | "disable" | "regenerate">("idle");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  function reset(next: typeof mode = "idle") {
    setMode(next);
    setPassword("");
    setCode("");
    setError(null);
  }

  const onError = (caught: unknown) => setError(getPublicErrorMessage(caught, "Não foi possível concluir. Tente de novo."));

  const start = useMutation({
    mutationFn: () => api.post<SetupData>("auth/mfa/setup/", { password }).then((response) => response.data),
    onSuccess: (data) => {
      setSetup(data);
      reset("scan");
    },
    onError,
  });
  const confirm = useMutation({
    mutationFn: () =>
      api.post<{ recovery_codes: string[] }>("auth/mfa/confirm/", { code }).then((response) => response.data),
    onSuccess: async (data) => {
      setCodes(data.recovery_codes);
      setSetup(null);
      reset("codes");
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError,
  });
  const disable = useMutation({
    mutationFn: () => api.post("auth/mfa/disable/", { password, code }),
    onSuccess: async () => {
      reset();
      toast.success("Verificação em duas etapas desativada.");
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError,
  });
  const regenerate = useMutation({
    mutationFn: () =>
      api.post<{ recovery_codes: string[] }>("auth/mfa/recovery-codes/", { code }).then((response) => response.data),
    onSuccess: async (data) => {
      setCodes(data.recovery_codes);
      reset("codes");
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError,
  });

  const data = status.data;
  const enabled = Boolean(data?.enabled);

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm sm:p-6" aria-labelledby="mfa-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-[60ch]">
          <h2 id="mfa-title" className="text-lg font-bold text-foreground">
            Verificação em duas etapas
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Além da senha, pede um código do app autenticador do seu celular. Vale também para entrar com Google ou
            Microsoft. Recomendado para quem acessa prontuário.
          </p>
        </div>
        {data ? (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
              enabled ? "bg-success-soft text-success" : "bg-secondary text-muted-foreground",
            )}
          >
            {enabled ? <ShieldCheck className="h-3.5 w-3.5" /> : <ShieldOff className="h-3.5 w-3.5" />}
            {enabled ? "Ativa" : "Desativada"}
          </span>
        ) : null}
      </div>

      <div className="mt-5">
        {status.isLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : status.isError ? (
          <p className="text-sm text-danger">Não foi possível carregar o estado da verificação.</p>
        ) : mode === "codes" ? (
          <RecoveryCodes
            codes={codes}
            onDone={() => {
              reset();
              onActivated?.();
            }}
          />
        ) : mode === "scan" && setup ? (
          <form
            className="grid gap-5 md:grid-cols-[180px_minmax(0,1fr)]"
            onSubmit={(event) => {
              event.preventDefault();
              confirm.mutate();
            }}
          >
            {/* QR gerado no servidor como SVG; nenhum serviço externo recebe o segredo. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={setup.qr_code} alt="QR code para o app autenticador" className="h-[180px] w-[180px] rounded-xl border border-border bg-white p-1" />
            <div className="grid content-start gap-3 text-sm">
              <p>
                1. No app autenticador, toque em <b>adicionar conta</b> e leia o QR code.
              </p>
              <p className="text-muted-foreground">
                Sem câmera? Digite esta chave:{" "}
                <code className="select-all break-all rounded-md bg-secondary px-1.5 py-0.5 font-mono text-xs">
                  {setup.secret}
                </code>
              </p>
              <p>2. Digite o código de 6 dígitos que o app mostrar.</p>
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-40">
                  <SmallField
                    label="Código"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={code}
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    className="font-mono tracking-[0.3em]"
                    autoFocus
                  />
                </div>
                <Button type="submit" isLoading={confirm.isPending} disabled={code.length !== 6} leftIcon={<Check className="h-4 w-4" />}>
                  Ativar
                </Button>
                <Button type="button" variant="ghost" onClick={() => { setSetup(null); reset(); }}>
                  Cancelar
                </Button>
              </div>
              {error && <p className="text-sm text-danger">{error}</p>}
            </div>
          </form>
        ) : mode === "password" ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              start.mutate();
            }}
          >
            <div className="w-full max-w-xs">
              <SmallField label="Confirme sua senha" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} autoFocus />
            </div>
            <Button type="submit" isLoading={start.isPending} disabled={!password}>
              Continuar
            </Button>
            <Button type="button" variant="ghost" onClick={() => reset()}>
              Cancelar
            </Button>
            {error && <p className="w-full text-sm text-danger">{error}</p>}
          </form>
        ) : mode === "disable" || mode === "regenerate" ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (mode === "disable") disable.mutate();
              else regenerate.mutate();
            }}
          >
            {mode === "disable" && data?.requires_password ? (
              <div className="w-full max-w-xs">
                <SmallField label="Senha" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} autoFocus />
              </div>
            ) : null}
            <div className="w-48">
              <SmallField
                label="Código do app ou de recuperação"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase().slice(0, 11))}
                className="font-mono"
                autoFocus={mode === "regenerate" || !data?.requires_password}
              />
            </div>
            <Button
              type="submit"
              variant={mode === "disable" ? "outline" : "primary"}
              isLoading={disable.isPending || regenerate.isPending}
              disabled={!code || (mode === "disable" && Boolean(data?.requires_password) && !password)}
            >
              {mode === "disable" ? "Desativar" : "Gerar novos códigos"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => reset()}>
              Cancelar
            </Button>
            {error && <p className="w-full text-sm text-danger">{error}</p>}
          </form>
        ) : enabled && data ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Ativa desde {data.confirmed_at ? new Date(data.confirmed_at).toLocaleDateString("pt-BR") : "—"} ·{" "}
              {data.recovery_codes_remaining} códigos de recuperação disponíveis
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" leftIcon={<KeyRound className="h-4 w-4" />} onClick={() => reset("regenerate")}>
                Gerar novos códigos
              </Button>
              <Button variant="ghost" onClick={() => reset("disable")}>
                Desativar
              </Button>
            </div>
          </div>
        ) : (
          <Button
            leftIcon={<ShieldCheck className="h-4 w-4" />}
            isLoading={start.isPending}
            onClick={() => (data?.requires_password ? reset("password") : start.mutate())}
          >
            Ativar verificação em duas etapas
          </Button>
        )}
      </div>
    </section>
  );
}
