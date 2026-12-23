"use client";

import { useMutation } from "@tanstack/react-query";
import { Building2, LogOut, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { LogoMark } from "@/components/brand/logo-mark";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { TwoFactorPanel } from "@/features/settings/components/two-factor-panel";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

/**
 * No lugar do painel enquanto falta ativar a verificação que a clínica exige.
 * O servidor já recusa os pedidos; esta tela só mostra o caminho (e a saída).
 */
export function MfaSetupGate() {
  const { logout } = useAuth();
  const { activeOrganization, organizations, isSwitching, refreshOrganizations, switchOrganization } = useOrganization();
  const others = organizations.filter((item) => item.id !== activeOrganization?.id && item.status === "active");
  const change = useMutation({
    mutationFn: switchOrganization,
    onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível trocar de clínica. Tente de novo.")),
  });

  return (
    <main className="min-h-dvh overflow-y-auto bg-background px-4 py-6 text-foreground sm:px-8">
      <div className="mx-auto grid w-full max-w-3xl gap-6">
        <div className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.02em]">
            <span className="grid size-[34px] place-items-center rounded-[11px] bg-foreground text-background">
              <LogoMark className="h-[13px] w-5" />
            </span>
            Elo
          </span>
          <Button variant="ghost" onClick={() => void logout()} leftIcon={<LogOut className="h-4 w-4" />}>
            Sair
          </Button>
        </div>

        <header>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Falta um passo para entrar</h1>
          <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-muted-foreground">
            <b className="font-medium text-foreground">{activeOrganization?.name}</b> pede verificação em duas etapas de
            quem acessa prontuários. Ative a sua com um app autenticador, como o Google Authenticator ou o Microsoft
            Authenticator. Leva cerca de dois minutos.
          </p>
        </header>

        <TwoFactorPanel onActivated={() => void refreshOrganizations()} />

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            disabled={isSwitching}
            onClick={() => void refreshOrganizations()}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Já ativei em outro aparelho
          </Button>
        </div>

        {others.length > 0 ? (
          <section aria-labelledby="other-clinics" className="rounded-xl border border-border bg-card p-5">
            <h2 id="other-clinics" className="text-sm font-semibold">
              Ou continue em outra clínica
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {others.map((organization) => (
                <li key={organization.id}>
                  <Button
                    variant="outline"
                    disabled={change.isPending || isSwitching}
                    onClick={() => change.mutate(organization.id)}
                    leftIcon={<Building2 className="h-4 w-4" />}
                  >
                    {organization.name}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </main>
  );
}
