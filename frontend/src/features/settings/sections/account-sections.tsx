"use client";

import * as React from "react";
import Link from "next/link";
import { Download, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useOrganization } from "@/contexts/organization";
import { isOwner } from "@/features/organizations/capabilities";
import { BillingShell } from "@/features/billing/billing-shell";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass } from "@/lib/form-styles";
import { saveBlob } from "@/lib/save-blob";
import { cn, todayISO } from "@/lib/utils";

import { Field, ReadOnlyNotice, SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";
import { fieldErrorsFrom, type FieldErrors } from "../field-errors";
import { useClosure, useClosureActions, type Closure } from "../fiscal";
import { sameClinicName } from "../fiscal-rules";

export function SubscriptionSection() {
  return <BillingShell mode="subscription" embedded />;
}

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });

export function ClosureSection() {
  const { activeMembership, activeOrganization } = useOrganization();
  const owner = isOwner(activeMembership);
  const closure = useClosure(owner);
  if (!owner) return <ReadOnlyNotice>Só o proprietário da clínica pode encerrar a conta.</ReadOnlyNotice>;
  if (closure.isLoading) return <SectionSkeleton />;
  if (closure.isError || !closure.data) {
    return (
      <SectionError
        message={getPublicErrorMessage(closure.error, "Não foi possível carregar.")}
        onRetry={() => void closure.refetch()}
      />
    );
  }
  return closure.data.pending ? (
    <PendingClosure closure={closure.data} />
  ) : (
    <RequestClosure closure={closure.data} name={activeOrganization?.name ?? ""} />
  );
}

function PendingClosure({ closure }: { closure: Closure }) {
  const { giveUp } = useClosureActions();
  async function cancel() {
    try {
      const result = await giveUp.mutateAsync();
      toast.success(
        result.renewal_resumed ? "Encerramento cancelado. A assinatura volta a renovar." : "Encerramento cancelado.",
      );
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível cancelar o pedido."));
    }
  }
  return (
    <SettingsCard
      title="Encerramento pedido"
      description={closure.requested_at ? `Pedido feito em ${longDate(closure.requested_at)}.` : undefined}
    >
      <div className="rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning">
        <p className="font-medium">
          Você pode desistir até {closure.effective_at ? longDate(closure.effective_at) : "o fim do prazo"}.
        </p>
        <p className="mt-1">
          Até lá tudo funciona como antes e nada foi apagado.
          {closure.renewal_canceled ? " A renovação da assinatura foi cancelada e volta se você desistir." : ""}
        </p>
      </div>
      <Button className="mt-4" leftIcon={<Undo2 className="size-4" />} isLoading={giveUp.isPending} onClick={() => void cancel()}>
        Desistir do encerramento
      </Button>
    </SettingsCard>
  );
}

const EXPORTS = [
  { id: "patients", title: "Pacientes", note: "Cadastros em planilha", url: "patients/export-csv/", file: "elo-pacientes", type: "csv" },
  { id: "finances", title: "Financeiro", note: "Lançamentos em planilha", url: "finances/export/", file: "elo-financeiro", type: "csv" },
  { id: "account", title: "Minha conta", note: "Perfil, acessos e vínculos", url: "auth/me/export/", file: "elo-meus-dados", type: "json" },
] as const;

function RequestClosure({ closure, name }: { closure: Closure; name: string }) {
  const { request } = useClosureActions();
  const [typed, setTyped] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [downloading, setDownloading] = React.useState<string | null>(null);

  async function download(item: (typeof EXPORTS)[number]) {
    setDownloading(item.id);
    try {
      const response = await api.get<Blob>(item.url, { responseType: "blob" });
      saveBlob(response.data, `${item.file}-${todayISO()}.${item.type}`);
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível gerar o arquivo agora."));
    } finally {
      setDownloading(null);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setErrors({});
    try {
      const result = await request.mutateAsync({ name: typed, password, reason });
      toast.success(`Pedido registrado. Você tem ${result.grace_days} dias para desistir.`);
    } catch (error) {
      setErrors(fieldErrorsFrom(error));
      toast.error(getPublicErrorMessage(error, "Não foi possível registrar o pedido."));
    } finally {
      setPassword("");
    }
  }

  return (
    <div className="grid gap-5">
      <SettingsCard title="Antes, leve seus dados" description="Os prontuários saem em PDF, paciente por paciente, na ficha de cada um.">
        <ul className="grid gap-2 sm:grid-cols-3">
          {EXPORTS.map((item) => (
            <li key={item.id} className="grid content-between gap-3 rounded-xl border border-border p-4">
              <span className="text-sm">
                <b className="block font-medium">{item.title}</b>
                <span className="text-xs text-muted-foreground">{item.note}</span>
              </span>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Download className="size-4" />}
                isLoading={downloading === item.id}
                disabled={downloading !== null}
                onClick={() => void download(item)}
              >
                Baixar
                <span className="sr-only"> {item.title}</span>
              </Button>
            </li>
          ))}
        </ul>
        <Link href="/dashboard/patients" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">
          Abrir Pacientes para exportar prontuários
        </Link>
      </SettingsCard>

      <SettingsCard title="Encerrar a conta da clínica" className="border-danger/30">
        <ul className="grid gap-1.5 text-sm text-muted-foreground">
          <li>• Você tem {closure.grace_days} dias para desistir. Nesse período tudo funciona como antes.</li>
          <li>• A assinatura deixa de renovar, a não ser que você tenha outra clínica em uso.</li>
          <li>• Nada é apagado: prontuários têm prazo legal de guarda, e nossa equipe conclui o encerramento com você.</li>
        </ul>
        <form onSubmit={(event) => void submit(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label={`Digite "${name}" para confirmar`} error={errors.name} className="sm:col-span-2">
            {(props) => (
              <input {...props} autoComplete="off" maxLength={160} className={fieldControlClass} value={typed} onChange={(e) => setTyped(e.target.value)} />
            )}
          </Field>
          {closure.requires_password ? (
            <Field label="Sua senha" error={errors.password} className="sm:col-span-2">
              {(props) => (
                <input {...props} type="password" autoComplete="current-password" className={fieldControlClass} value={password} onChange={(e) => setPassword(e.target.value)} />
              )}
            </Field>
          ) : null}
          <Field label="O que motivou?" optional error={errors.reason} hint="Não inclua dados de pacientes." className="sm:col-span-2">
            {(props) => (
              <textarea {...props} maxLength={1000} className={cn(fieldControlClass, "h-20 py-2.5")} value={reason} onChange={(e) => setReason(e.target.value)} />
            )}
          </Field>
          <div>
            <Button
              type="submit"
              variant="outline"
              className="border-danger/40 text-danger"
              isLoading={request.isPending}
              disabled={!sameClinicName(typed, name) || (closure.requires_password && !password)}
            >
              Pedir encerramento
            </Button>
          </div>
        </form>
      </SettingsCard>
    </div>
  );
}
