"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Building2,
  CreditCard,
  DoorClosed,
  HeartPulse,
  ReceiptText,
  CalendarClock,
  CalendarOff,
  DoorOpen,
  Globe,
  MessageCircle,
  FileText,
  Percent,
  HeartHandshake,
  Stethoscope,
  Tags,
  Truck,
  HandCoins,
  LayoutGrid,
  Palette,
  Search,
  ShieldCheck,
  ShieldHalf,
  UserRound,
  Users,
  type LucideIcon,
  Sparkles,
} from "lucide-react";

import { useOrganization } from "@/contexts/organization";
import { can, isOwner, type Capability } from "@/features/organizations/capabilities";
import { fieldSelectClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { ReadOnlyNotice, SectionSkeleton } from "./components/settings-ui";
import { UnsavedChangesProvider, useUnsavedChanges } from "./components/unsaved-changes";
import { ClosureSection, SubscriptionSection } from "./sections/account-sections";
import { AgendaSection } from "./sections/agenda-section";
import { BookingSection } from "./sections/booking-section";
import { AttendanceSection } from "./sections/attendance-section";
import { ClinicSection } from "./sections/clinic-section";
import {
  ExpenseCategoriesSection,
  InsurancesSection,
  RoomsSection,
  ServiceTypesSection,
  SuppliersSection,
} from "./sections/catalog-sections";
import { DocumentsSection } from "./sections/documents-section";
import { InvoiceSection } from "./sections/invoice-section";
import { LiaSection } from "./sections/lia-section";
import { HolidaysSection } from "./sections/holidays-section";
import { AppearanceSection, PrivacySection, ShortcutsSection } from "./sections/other-sections";
import { PayoutSection } from "./sections/payout-section";
import { ReceitaSaudeSection } from "./sections/receita-saude-section";
import { ProfileSection } from "./sections/profile-section";
import { SecuritySection } from "./sections/security-section";
import { WhatsAppSection } from "./sections/whatsapp-section";
import { TeamSection } from "./sections/team-section";

export type SettingsSectionId =
  | "perfil"
  | "clinica"
  | "agenda"
  | "feriados"
  | "salas"
  | "tipos"
  | "convenios"
  | "categorias"
  | "fornecedores"
  | "repasse"
  | "nota-fiscal"
  | "receita-saude"
  | "assinatura"
  | "encerrar"
  | "documentos"
  | "whatsapp"
  | "agendamento"
  | "atendimento"
  | "equipe"
  | "lia"
  | "seguranca"
  | "privacidade"
  | "aparencia"
  | "mais";

interface SectionDef {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Termos extras para a busca do menu. */
  keywords?: string;
  /** Permissão para abrir. Sem ela, a seção é da própria pessoa. */
  needs?: Capability;
  ownerOnly?: boolean;
  render: () => React.ReactNode;
}

const GROUPS: Array<{ title: string; sections: SectionDef[] }> = [
  {
    title: "Você",
    sections: [
      { id: "perfil", label: "Perfil", description: "Foto, registro profissional, abordagem e contato.", icon: UserRound, render: () => <ProfileSection /> },
      { id: "seguranca", label: "Segurança", description: "Senha, verificação em duas etapas e sessões ativas.", icon: ShieldCheck, render: () => <SecuritySection /> },
      { id: "privacidade", label: "Privacidade e dados", description: "Baixar seus dados e pedir a exclusão da conta.", icon: ShieldHalf, render: () => <PrivacySection /> },
      { id: "aparencia", label: "Aparência", description: "Tema claro, escuro ou automático e a Lia no canto.", icon: Palette, keywords: "tema mascote lia assistente", render: () => <AppearanceSection /> },
    ],
  },
  {
    title: "Clínica",
    sections: [
      { id: "clinica", needs: "settings.clinic_view", label: "Clínica", description: "Dados, fiscal, horários, banco e registro profissional.", icon: Building2, keywords: "nome cnpj cpf endereço logo telefone pix banco conta crp conselho regime cnae funcionamento", render: () => <ClinicSection /> },
      { id: "agenda", needs: "settings.schedule_view", label: "Agenda", description: "Intervalo, início e fim da grade, fuso e conflitos.", icon: CalendarClock, keywords: "horário intervalo fuso conflito sobreposição", render: () => <AgendaSection /> },
      { id: "feriados", needs: "settings.holidays_view", label: "Feriados", description: "Dias em que a clínica fecha ou pede atenção ao agendar.", icon: CalendarOff, keywords: "folga recesso nacional", render: () => <HolidaysSection /> },
      { id: "atendimento", needs: "settings.attendance_view", label: "Atendimento e cobrança", description: "Valor padrão, modalidade e políticas de falta e cancelamento.", icon: HandCoins, render: () => <AttendanceSection /> },
      { id: "documentos", needs: "settings.documents_view", label: "Documentos", description: "Logo, cores, cabeçalho e rodapé dos PDFs.", icon: FileText, keywords: "identidade visual logo papel timbrado cabeçalho rodapé cor fonte recibo", render: () => <DocumentsSection /> },
      { id: "equipe", needs: "organization.manage_members", label: "Equipe", description: "Convites, papéis, acesso e segurança de cada pessoa.", icon: Users, keywords: "convite papel verificação duas etapas totp 2fa autenticador", render: () => <TeamSection /> },
      { id: "lia", ownerOnly: true, label: "Lia e IA", description: "Rascunhos clínicos com IA, desligados por padrão.", icon: Sparkles, keywords: "inteligência artificial assistente evolução rascunho prontuário anamnese resumo", render: () => <LiaSection /> },
    ],
  },
  {
    title: "Atendimento",
    sections: [
      { id: "tipos", needs: "settings.service_types_view", label: "Tipos de atendimento", description: "Duração e valor que já vêm ao agendar.", icon: Stethoscope, keywords: "avaliação retorno psicoterapia duração valor", render: () => <ServiceTypesSection /> },
      { id: "convenios", needs: "settings.insurances_view", label: "Convênios", description: "Planos aceitos e quanto cada um paga.", icon: HeartHandshake, keywords: "plano saúde unimed valor", render: () => <InsurancesSection /> },
      { id: "salas", needs: "settings.rooms_view", label: "Salas", description: "Salas físicas e virtuais, com cor na agenda.", icon: DoorOpen, keywords: "consultório virtual cor", render: () => <RoomsSection /> },
    ],
  },
  {
    title: "Financeiro",
    sections: [
      { id: "categorias", needs: "settings.expense_categories_view", label: "Categorias de despesa", description: "Como as despesas são agrupadas.", icon: Tags, keywords: "água luz aluguel imposto", render: () => <ExpenseCategoriesSection /> },
      { id: "fornecedores", needs: "settings.suppliers_view", label: "Fornecedores", description: "Quem a clínica paga, com dados bancários.", icon: Truck, keywords: "pix banco pagar", render: () => <SuppliersSection /> },
      { id: "repasse", needs: "settings.payout_view", label: "Repasse", description: "Quanto cada profissional recebe por sessão.", icon: Percent, keywords: "comissão porcentagem percentual profissional fechamento", render: () => <PayoutSection /> },
      { id: "nota-fiscal", needs: "settings.invoice_view", label: "Nota fiscal", description: "Dados da empresa e do serviço, e o que falta para emitir.", icon: ReceiptText, keywords: "nfs-e nfse imposto iss prefeitura cnpj ibge", render: () => <InvoiceSection /> },
      { id: "receita-saude", label: "Receita Saúde", description: "Recibos de pessoa física pelo Carnê-Leão.", icon: HeartPulse, keywords: "carnê-leão carne leao recibo cpf imposto renda", render: () => <ReceitaSaudeSection /> },
    ],
  },
  {
    title: "Comunicação",
    sections: [
      { id: "whatsapp", needs: "settings.whatsapp_view", label: "WhatsApp", description: "Lembretes, aniversário, cobrança e avisos.", icon: MessageCircle, keywords: "mensagem lembrete aniversário cobrança cancelamento meta api", render: () => <WhatsAppSection /> },
      { id: "agendamento", needs: "settings.online_booking_view", label: "Agendamento online", description: "Página pública, regras, marca e política.", icon: Globe, keywords: "link público slug endereço cpf código banner cor política", render: () => <BookingSection /> },
    ],
  },
  {
    title: "Mais",
    sections: [
      { id: "assinatura", label: "Assinatura", description: "Plano, renovação e faturas do Elo.", icon: CreditCard, keywords: "plano mensalidade fatura pagamento cancelar", render: () => <SubscriptionSection /> },
      { id: "mais", label: "Outras configurações", description: "Agenda, notificações e comunicações.", icon: LayoutGrid, render: () => <ShortcutsSection /> },
      { id: "encerrar", ownerOnly: true, label: "Encerrar conta", description: "Leve seus dados e peça o encerramento da clínica.", icon: DoorClosed, keywords: "excluir apagar cancelar conta sair exportar", render: () => <ClosureSection /> },
    ],
  },
];

const ALL_SECTIONS = GROUPS.flatMap((group) => group.sections);

/** Nomes antigos e em inglês ainda usados por links e notificações. */
const ALIASES: Record<string, SettingsSectionId> = {
  profile: "perfil",
  security: "seguranca",
  privacy: "privacidade",
  appearance: "aparencia",
  practice: "clinica",
  consultorio: "clinica",
  organizacao: "clinica",
  organization: "clinica",
  holidays: "feriados",
  attendance: "atendimento",
  team: "equipe",
  integrations: "mais",
  billing: "assinatura",
  nfse: "nota-fiscal",
};

export function resolveSection(value: string | null): SettingsSectionId {
  if (!value) return "perfil";
  if (ALL_SECTIONS.some((section) => section.id === value)) return value as SettingsSectionId;
  return ALIASES[value] ?? "perfil";
}

function normalize(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function SettingsPageContent() {
  return (
    <UnsavedChangesProvider>
      <SettingsShell />
    </UnsavedChangesProvider>
  );
}

function SettingsShell() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = resolveSection(searchParams.get("tab"));
  const { confirmLeave } = useUnsavedChanges();
  const current = ALL_SECTIONS.find((section) => section.id === active) ?? ALL_SECTIONS[0];
  const [search, setSearch] = React.useState("");
  const term = normalize(search);
  const { activeMembership, isLoading } = useOrganization();
  const allowed = (section: SectionDef) =>
    (!section.needs || can(activeMembership, section.needs)) &&
    (!section.ownerOnly || isOwner(activeMembership));
  const available = GROUPS.map((group) => ({ ...group, sections: group.sections.filter(allowed) })).filter(
    (group) => group.sections.length,
  );
  const groups = available.map((group) => ({
    ...group,
    sections: group.sections.filter((section) =>
      normalize(`${section.label} ${section.description} ${section.keywords ?? ""}`).includes(term),
    ),
  })).filter((group) => group.sections.length);
  const headingRef = React.useRef<HTMLHeadingElement>(null);

  async function go(id: SettingsSectionId) {
    if (id === active) return;
    if (!(await confirmLeave())) return;
    router.replace(`${pathname}?tab=${id}`, { scroll: false });
    headingRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Configurações</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Sua conta, o consultório e como você atende.</p>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)]">
        <nav aria-label="Seções de configurações" className="min-w-0 lg:sticky lg:top-20 lg:h-fit">
          {/* Celular e tablet: um seletor agrupado no lugar do menu. */}
          <label className="block lg:hidden">
            <span className="sr-only">Seção de configurações</span>
            <select
              value={active}
              onChange={(event) => void go(event.target.value as SettingsSectionId)}
              className={fieldSelectClass}
            >
              {allowed(current) ? null : <option value={active}>{current.label}</option>}
              {available.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.sections.map((section) => (
                    <option key={section.id} value={section.id}>
                      {section.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {/* Desktop: grupos com ícones. */}
          <div className="hidden space-y-5 rounded-2xl border border-border bg-card p-2.5 lg:block">
            <label className="relative block">
              <span className="sr-only">Buscar configuração</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar"
                className="h-9 w-full rounded-xl border border-border bg-background/40 pl-9 pr-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            {groups.length === 0 ? <p className="px-2.5 pb-1 text-xs text-muted-foreground">Nada encontrado.</p> : null}
            {groups.map((group) => (
              <div key={group.title}>
                <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{group.title}</p>
                <ul className="space-y-0.5">
                  {group.sections.map((section) => {
                    const Icon = section.icon;
                    const on = section.id === active;
                    return (
                      <li key={section.id}>
                        <button
                          type="button"
                          aria-current={on ? "page" : undefined}
                          onClick={() => void go(section.id)}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium transition",
                            on ? "bg-primary/10 text-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                          )}
                        >
                          <Icon className={cn("size-4 shrink-0", on ? "text-primary" : "")} aria-hidden="true" />
                          {section.label}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <section className="min-w-0" aria-labelledby="settings-section-title">
          <div className="mb-4">
            <h2 id="settings-section-title" ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-foreground outline-none">
              {current.label}
            </h2>
            <p className="text-sm text-muted-foreground">{current.description}</p>
          </div>
          {(current.needs || current.ownerOnly) && isLoading ? (
            <SectionSkeleton />
          ) : allowed(current) ? (
            <React.Fragment key={current.id}>{current.render()}</React.Fragment>
          ) : (
            <ReadOnlyNotice>Seu papel nesta clínica não dá acesso a esta seção. Peça ao proprietário, se precisar dela.</ReadOnlyNotice>
          )}
        </section>
      </div>
    </div>
  );
}
