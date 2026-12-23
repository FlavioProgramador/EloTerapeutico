"use client";

import Link from "next/link";
import { ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";
import { useSetTeamSecurity, useTeamSecurity } from "../use-settings";

function people(count: number) {
  return count === 1 ? "1 pessoa com acesso a prontuário ainda não ativou" : `${count} pessoas com acesso a prontuário ainda não ativaram`;
}

/** Exige a verificação em duas etapas de quem acessa prontuário. Só proprietário e administrador. */
export function TeamSecurityCard({ organizationId }: { organizationId: string }) {
  const state = useTeamSecurity(organizationId);
  const update = useSetTeamSecurity(organizationId);
  const confirm = useConfirm();

  if (state.isLoading) return <SectionSkeleton />;
  if (state.isError || !state.data) {
    return <SectionError message="Não foi possível carregar a segurança da equipe." onRetry={() => void state.refetch()} />;
  }
  const { require_mfa: required, own_mfa_enabled: ownEnabled, members_without_mfa: missing } = state.data;

  async function toggle() {
    const ok = await confirm(
      required
        ? {
            title: "Deixar de exigir a verificação?",
            description: "Quem já ativou continua protegido. Os demais voltam a entrar só com senha, Google ou Microsoft.",
            confirmLabel: "Deixar de exigir",
            tone: "danger",
          }
        : {
            title: "Exigir verificação em duas etapas?",
            description: missing
              ? `${people(missing)}. A partir de agora, é preciso ativar para voltar a usar a clínica, mesmo com o sistema já aberto.`
              : "Todos com acesso a prontuário já ativaram. Quem entrar na equipe vai precisar ativar também.",
            confirmLabel: "Exigir da equipe",
          },
    );
    if (!ok) return;
    update.mutate(!required, {
      onSuccess: (data) =>
        toast.success(data.require_mfa ? "A verificação em duas etapas agora é obrigatória." : "A verificação em duas etapas voltou a ser opcional."),
      onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar. Tente de novo.")),
    });
  }

  return (
    <SettingsCard
      title="Verificação em duas etapas da equipe"
      description="Peça um código do app autenticador a quem acessa prontuário: proprietários, administradores e terapeutas. Vale também para quem entra com Google ou Microsoft."
      action={
        required || ownEnabled ? (
          <Button type="button" variant={required ? "outline" : "primary"} onClick={() => void toggle()} isLoading={update.isPending}>
            {required ? "Deixar de exigir" : "Exigir da equipe"}
          </Button>
        ) : null
      }
    >
      <p className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
        {required ? (
          <ShieldCheck className="h-4 w-4 text-success" aria-hidden="true" />
        ) : (
          <ShieldOff className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        )}
        <span className="font-medium text-foreground">{required ? "Obrigatória" : "Opcional"}</span>
        <span className="text-muted-foreground">{missing ? `${people(missing)}.` : "Todos com acesso a prontuário já ativaram."}</span>
      </p>
      {!required && !ownEnabled ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/50 px-4 py-3 text-sm text-muted-foreground">
          <span className="min-w-0 flex-1">Para exigir da equipe, ative primeiro a verificação da sua conta. Assim você não fica de fora.</span>
          <Link
            href="/dashboard/configuracoes?tab=seguranca"
            className="inline-flex h-9 shrink-0 items-center rounded-full border border-border bg-card px-3.5 text-[13px] font-medium text-foreground hover:bg-secondary"
          >
            Ativar a minha
          </Link>
        </div>
      ) : null}
    </SettingsCard>
  );
}
