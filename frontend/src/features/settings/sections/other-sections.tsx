"use client";

import * as React from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { ArrowUpRight, Bell, CalendarClock, MessageSquare, Monitor, Moon, Plug, Sun } from "lucide-react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ChoiceCards, SwitchRow } from "@/components/ui/form-kit";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrganization } from "@/contexts/organization";
import { setMascotVisible, useMascotVisible } from "@/features/assistant/mascot-preference";
import { useClinicSetup, useUpdateClinicSetup } from "@/features/dashboard/clinic-setup";
import { can } from "@/features/organizations/capabilities";
import { getPublicErrorMessage } from "@/lib/errors/public-error";

import { PrivacyPanel } from "../components/privacy-panels";
import { SettingsCard } from "../components/settings-ui";
import { useSettingsProfile } from "../use-settings";

export function PrivacySection() {
  return (
    <div className="space-y-5">
      <PrivacyPanel />
      <SettingsCard
        title="Como o Elo trata dados de pacientes"
        description="Prontuários e cadastros pertencem ao consultório e seguem o prazo legal de guarda."
      >
        <ul className="grid gap-2 text-sm text-muted-foreground">
          <li>• Dados sensíveis ficam criptografados e cada acesso a prontuário é registrado.</li>
          <li>• A exportação acima traz apenas os dados da sua conta, não os prontuários.</li>
          <li>
            • Leia a{" "}
            <Link href="/politica-de-privacidade" className="font-medium text-primary hover:underline">
              política de privacidade
            </Link>{" "}
            e os{" "}
            <Link href="/termos-de-uso" className="font-medium text-primary hover:underline">
              termos de uso
            </Link>
            .
          </li>
        </ul>
      </SettingsCard>
    </div>
  );
}

type ThemeChoice = "light" | "dark" | "system";

const subscribeNoop = () => () => undefined;

export function AppearanceSection() {
  const { activeMembership } = useOrganization();
  const mascot = useMascotVisible();
  const { theme, setTheme } = useTheme();
  // O tema salvo só existe no navegador; no servidor mostra o esqueleto.
  const mounted = React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  return (
    <div className="space-y-5">
    <SettingsCard
      title="Tema"
      description="Vale para este navegador. No automático, o Elo acompanha o modo claro ou escuro do sistema."
    >
      {mounted ? (
        <div className="max-w-2xl">
          <ChoiceCards<ThemeChoice>
            label="Tema da interface"
            value={(theme as ThemeChoice) ?? "dark"}
            onChange={(value) => setTheme(value)}
            options={[
              { value: "light", title: "Claro", description: "Fundo claro, bom de dia", icon: <Sun className="size-4" />, tone: "bg-warning-soft text-warning" },
              { value: "dark", title: "Escuro", description: "Menos brilho, padrão do Elo", icon: <Moon className="size-4" />, tone: "bg-info-soft text-info" },
              { value: "system", title: "Automático", description: "Segue o sistema", icon: <Monitor className="size-4" />, tone: "bg-primary/10 text-primary" },
            ]}
          />
        </div>
      ) : (
        <Skeleton className="h-16 w-full max-w-2xl rounded-2xl" />
      )}
    </SettingsCard>
    {mounted && can(activeMembership, "assistant.use") && (
      <SettingsCard title="Lia" description="Vale para este navegador. A tela da Lia continua disponível no topo.">
        <div className="max-w-2xl">
          <SwitchRow
            checked={mascot}
            onChange={setMascotVisible}
            title="Mostrar a Lia no canto das telas"
            description="Um atalho para falar com ela sem sair de onde você está."
          />
        </div>
      </SettingsCard>
    )}
    </div>
  );
}

const SHORTCUTS = [
  {
    href: "/dashboard/agenda",
    title: "Agenda",
    description: "Expediente, horários livres, duração e intervalo das sessões e preferências do calendário.",
    icon: CalendarClock,
  },
  {
    href: "/dashboard/notificacoes",
    title: "Notificações",
    description: "O que avisar no sistema e por e-mail, por categoria.",
    icon: Bell,
  },
  {
    href: "/dashboard/comunicacoes",
    title: "Comunicações com pacientes",
    description: "Canais, modelos de mensagem e automações de lembrete.",
    icon: MessageSquare,
  },
] as const;

export function ShortcutsSection() {
  const profile = useSettingsProfile();
  const isPlatformAdmin = profile.data?.role === "admin";
  const items = isPlatformAdmin
    ? [
        ...SHORTCUTS,
        {
          href: "/dashboard/configuracoes/integracoes",
          title: "Integrações",
          description: "Saúde do gateway de pagamento e dos webhooks (administração).",
          icon: Plug,
        },
      ]
    : SHORTCUTS;
  return (
    <div className="space-y-5">
    <SettingsCard title="Outras configurações" description="Estas preferências ficam nas próprias telas, perto de onde são usadas.">
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className="group flex h-full items-start gap-3 rounded-2xl border border-border bg-background/40 p-4 transition hover:border-primary/40 hover:bg-primary/5"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary" aria-hidden="true">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-sm font-medium text-foreground">
                    {item.title}
                    <ArrowUpRight className="size-3.5 text-muted-foreground transition group-hover:text-primary" aria-hidden="true" />
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{item.description}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </SettingsCard>
    <SetupReminder />
    </div>
  );
}

/** "Configure sua clínica" dispensado: dá para trazer de volta. */
function SetupReminder() {
  const { activeMembership } = useOrganization();
  const canManage = Boolean(activeMembership && can(activeMembership, "organization.manage_settings"));
  const setup = useClinicSetup(canManage);
  const update = useUpdateClinicSetup();
  if (!setup.data?.dismissed) return null;
  return (
    <SettingsCard
      title="Configure sua clínica"
      description={`Os passos iniciais foram dispensados com ${setup.data.done} de ${setup.data.total} concluídos.`}
    >
      <Button
        variant="outline"
        isLoading={update.isPending}
        onClick={() =>
          update.mutate(
            { dismissed: false },
            {
              onSuccess: () => toast.success("Os passos voltaram para a Visão geral."),
              onError: (error) => toast.error(getPublicErrorMessage(error, "Não foi possível salvar.")),
            },
          )
        }
      >
        Mostrar os passos de novo
      </Button>
    </SettingsCard>
  );
}
