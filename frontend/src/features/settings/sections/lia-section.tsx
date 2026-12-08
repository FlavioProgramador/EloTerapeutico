"use client";

import { ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useClinicalDrafts, useSetClinicalDrafts } from "@/features/assistant/clinical-drafts";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { ReadOnlyNotice, SectionError, SectionSkeleton, SettingsCard } from "../components/settings-ui";

const RISKS = [
  "As anotações da sessão que o terapeuta escolher organizar saem do Elo para o provedor de IA configurado.",
  "Antes de sair, o texto perde o nome dos pacientes, CPF, e-mail e telefone, mas outros detalhes da sessão vão como foram escritos.",
  "A Lia só reorganiza o que foi escrito. Mesmo assim pode errar, omitir ou mudar o sentido: o terapeuta revisa e confirma antes de usar.",
  "Nada é salvo sem o terapeuta salvar a evolução. Cada envio fica na auditoria, sem o conteúdo.",
];

/** Liga o rascunho de evolução com a Lia para a clínica. Só o dono muda. */
export function LiaSection() {
  const state = useClinicalDrafts();
  const update = useSetClinicalDrafts();
  const confirm = useConfirm();

  if (state.isLoading) return <SectionSkeleton />;
  if (state.isError || !state.data) {
    return <SectionError message="Não foi possível carregar a configuração da Lia." onRetry={() => state.refetch()} />;
  }
  const { enabled, can_manage, available } = state.data;

  async function toggle() {
    if (!enabled) {
      const ok = await confirm({
        title: "Ligar o rascunho de evolução com IA?",
        description: "As anotações que cada terapeuta escolher organizar vão para o provedor de IA. Combine o uso com a equipe e, se for o caso, informe os pacientes.",
        confirmLabel: "Ligar",
      });
      if (!ok) return;
    }
    update.mutate(!enabled, {
      onSuccess: (data) => toast.success(data.enabled ? "Rascunho com IA ligado." : "Rascunho com IA desligado."),
      onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar. Tente de novo.")),
    });
  }

  return (
    <SettingsCard
      title="Rascunho de evolução com a Lia"
      description="No editor de evolução, a Lia organiza as anotações da sessão em seções, sem acrescentar nada. Fica desligado até você ligar."
      action={
        can_manage ? (
          <Button type="button" variant={enabled ? "outline" : "primary"} onClick={toggle} isLoading={update.isPending} disabled={!available && !enabled}>
            {enabled ? "Desligar" : "Ligar"}
          </Button>
        ) : null
      }
    >
      {!can_manage && <ReadOnlyNotice>Só o dono da clínica pode ligar ou desligar.</ReadOnlyNotice>}
      <p className="text-sm font-medium text-foreground" aria-live="polite">
        Situação: {enabled ? "ligado para toda a clínica" : "desligado"}
      </p>
      {!available && (
        <p className="mt-2 text-sm text-muted-foreground">
          A IA ainda não está disponível nesta clínica (plano sem IA ou provedor não configurado).
        </p>
      )}
      <div className="mt-4 rounded-xl border border-warning/30 bg-warning/5 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
          {enabled ? "Enquanto estiver ligado" : "Antes de ligar"}
        </p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          {RISKS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
    </SettingsCard>
  );
}
