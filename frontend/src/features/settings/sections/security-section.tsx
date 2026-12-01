"use client";

import * as React from "react";
import { Eye, EyeOff, KeyRound, LogOut, Monitor, Smartphone } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/auth";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";

import { ConnectedAccountsPanel } from "../components/privacy-panels";
import { Field, SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";
import { TwoFactorPanel } from "../components/two-factor-panel";
import { useReportDirty } from "../components/unsaved-changes";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import { settingsService } from "../settings.service";
import type { AuthSessionItem } from "../types";
import { useAuthSessions, useRevokeOtherSessions, useRevokeSession } from "../use-settings";

export function SecuritySection() {
  return (
    <div className="space-y-5">
      <PasswordCard />
      <TwoFactorPanel />
      <SessionsCard />
      <ConnectedAccountsPanel />
    </div>
  );
}

/** "Chrome no Windows" a partir do user agent, sem expor a string inteira. */
export function describeDevice(userAgent: string) {
  const ua = userAgent || "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  const system = /Windows/.test(ua)
    ? "Windows"
    : /iPhone|iPad/.test(ua)
      ? "iOS"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  const mobile = /Mobile|Android|iPhone/.test(ua);
  if (!browser && !system) return { label: "Dispositivo não identificado", mobile };
  return { label: [browser || "Navegador", system && `no ${system}`].filter(Boolean).join(" "), mobile };
}

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });

function SessionsCard() {
  const sessions = useAuthSessions();
  const revoke = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();
  const confirm = useConfirm();
  const others = (sessions.data ?? []).filter((item) => !item.is_current);

  async function onRevoke(session: AuthSessionItem) {
    const device = describeDevice(session.user_agent).label;
    const ok = await confirm({
      title: "Encerrar esta sessão?",
      description: `${device} precisará entrar de novo.`,
      confirmLabel: "Encerrar",
      tone: "danger",
    });
    if (!ok) return;
    revoke.mutate(session.public_id, {
      onSuccess: () => toast.success("Sessão encerrada."),
      onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível encerrar a sessão.")),
    });
  }

  async function onRevokeOthers() {
    const ok = await confirm({
      title: "Encerrar as outras sessões?",
      description: "Todos os outros dispositivos saem da conta. Este continua conectado.",
      confirmLabel: "Encerrar outras",
      tone: "danger",
    });
    if (!ok) return;
    revokeOthers.mutate(undefined, {
      onSuccess: (data) =>
        toast.success(data.revoked_sessions ? `${data.revoked_sessions} sessão(ões) encerrada(s).` : "Não havia outras sessões."),
      onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível encerrar as sessões.")),
    });
  }

  return (
    <SettingsCard
      title="Sessões ativas"
      description="Aparelhos com a sua conta aberta. Encerre os que você não reconhece."
      action={
        others.length > 0 ? (
          <Button type="button" variant="outline" size="sm" isLoading={revokeOthers.isPending} leftIcon={<LogOut className="h-4 w-4" />} onClick={() => void onRevokeOthers()}>
            Encerrar outras
          </Button>
        ) : null
      }
    >
      {sessions.isLoading ? (
        <SectionSkeleton />
      ) : sessions.isError ? (
        <SectionError message="Não foi possível carregar as sessões." onRetry={() => void sessions.refetch()} />
      ) : (sessions.data ?? []).length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">Nenhuma sessão ativa encontrada.</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {sessions.data?.map((session) => {
            const device = describeDevice(session.user_agent);
            const Icon = device.mobile ? Smartphone : Monitor;
            return (
              <li key={session.public_id} className="flex flex-wrap items-center gap-3 p-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-muted-foreground" aria-hidden="true">
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">
                    {device.label}
                    {session.is_current ? (
                      <span className="ml-2 rounded-full bg-success-soft px-2 py-0.5 text-[11px] font-medium text-success">Este aparelho</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Última atividade {dateTime.format(new Date(session.last_seen_at))} · entrou em {dateTime.format(new Date(session.created_at))}
                  </p>
                </div>
                {!session.is_current ? (
                  <Button type="button" variant="ghost" size="sm" className="text-danger" disabled={revoke.isPending} onClick={() => void onRevoke(session)}>
                    Encerrar
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}

function PasswordCard() {
  const { logout } = useAuth();
  const [values, setValues] = React.useState({ current_password: "", new_password: "", new_password_confirm: "" });
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [show, setShow] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const dirty = Object.values(values).some(Boolean);
  useReportDirty("password", dirty);

  const set = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const next: FieldErrors = {};
    if (!values.current_password) next.current_password = "Informe a senha atual.";
    if (values.new_password.length < 8) next.new_password = "A nova senha precisa de pelo menos 8 caracteres.";
    else if (values.new_password === values.current_password) next.new_password = "A nova senha deve ser diferente da atual.";
    if (values.new_password_confirm !== values.new_password) next.new_password_confirm = "As senhas não conferem.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      await settingsService.changePassword(values);
      setValues({ current_password: "", new_password: "", new_password_confirm: "" });
      toast.success("Senha alterada. Entre de novo com a nova senha.");
      // O backend encerra todas as sessões ao trocar a senha; logout leva ao login.
      await logout();
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível alterar a senha."));
    } finally {
      setSaving(false);
    }
  }

  const type = show ? "text" : "password";
  return (
    <SettingsCard
      title="Senha"
      description="Ao trocar a senha, todas as sessões são encerradas, inclusive esta. Você entra de novo em seguida."
      action={
        <Button type="button" variant="ghost" size="sm" onClick={() => setShow((value) => !value)} leftIcon={show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}>
          {show ? "Ocultar" : "Mostrar"}
        </Button>
      }
    >
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={(event) => void submit(event)} noValidate>
        <Field label="Senha atual" required error={errors.current_password}>
          {(props) => <input {...props} type={type} autoComplete="current-password" className={fieldControlClass} value={values.current_password} onChange={set("current_password")} />}
        </Field>
        <Field label="Nova senha" required hint="Mínimo de 8 caracteres; evite dados pessoais." error={errors.new_password}>
          {(props) => <input {...props} type={type} autoComplete="new-password" className={fieldControlClass} value={values.new_password} onChange={set("new_password")} />}
        </Field>
        <Field label="Confirmar nova senha" required error={errors.new_password_confirm}>
          {(props) => <input {...props} type={type} autoComplete="new-password" className={fieldControlClass} value={values.new_password_confirm} onChange={set("new_password_confirm")} />}
        </Field>
        <div className="sm:col-span-3 flex justify-end">
          <Button type="submit" isLoading={saving} disabled={!dirty} leftIcon={<KeyRound className="h-4 w-4" />}>
            Alterar senha
          </Button>
        </div>
      </form>
    </SettingsCard>
  );
}
