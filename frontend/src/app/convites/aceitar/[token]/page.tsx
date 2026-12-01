"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  Clock3,
  Loader2,
  LogOut,
  MailCheck,
  ShieldCheck,
  UserRound,
  UsersRound,
  XCircle,
} from "lucide-react";

import { LogoMark } from "@/components/brand/logo-mark";
import { useAuth } from "@/contexts/auth";
import { useOrganization } from "@/contexts/organization";
import { InviteSignupForm } from "@/features/organizations/invite-signup-form";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

type InvitationStatus = "pending" | "accepted" | "expired" | "revoked" | "invalid";

interface InvitationPreview {
  status: InvitationStatus;
  organization_name?: string;
  role?: string;
  role_label?: string;
  invited_by?: string;
  email_masked?: string;
  expires_at?: string;
  signed_in_as?: string | null;
  matches_current_user?: boolean;
}

/** O que cada papel acessa, em linguagem simples (espelha as permissões do backend). */
const ROLE_ACCESS: Record<string, string> = {
  owner: "Acesso completo, inclusive equipe, plano e configurações.",
  admin: "Gestão do consultório e da equipe, sem transferir a propriedade.",
  therapist: "Agenda, pacientes e prontuários dos seus atendimentos.",
  receptionist: "Agenda, cadastro de pacientes e comunicações. Não vê prontuário nem financeiro.",
  finance: "Financeiro e relatórios. Não vê prontuário.",
  viewer: "Consulta as informações, sem editar.",
};

const ENDED: Record<Exclude<InvitationStatus, "pending">, { title: string; text: string; Icon: typeof XCircle }> = {
  accepted: {
    title: "Este convite já foi usado",
    text: "Ele vale uma vez só. Se foi você quem aceitou, é só entrar na sua conta.",
    Icon: CheckCircle2,
  },
  expired: {
    title: "Este convite expirou",
    text: "Convites valem por alguns dias. Peça um novo a quem convidou você.",
    Icon: Clock3,
  },
  revoked: {
    title: "Este convite foi cancelado",
    text: "Quem convidou cancelou este link. Se foi engano, peça um novo convite.",
    Icon: XCircle,
  },
  invalid: {
    title: "Não encontramos este convite",
    text: "O link pode estar incompleto ou ter sido substituído por um mais novo. Use o link do e-mail mais recente.",
    Icon: AlertTriangle,
  },
};

function formatDate(value?: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" }).format(
    new Date(value),
  );
}

export default function AcceptInvitationPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading, logout } = useAuth();
  const { refreshOrganizations } = useOrganization();
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [signingUp, setSigningUp] = useState(false);
  const invitePath = `/convites/aceitar/${token}`;

  const preview = useQuery({
    queryKey: ["invitation-preview", token, isAuthenticated],
    queryFn: async () =>
      (await api.post<InvitationPreview>("organizations/invitations/preview/", { token })).data,
    enabled: !authLoading,
    retry: false,
  });

  async function accept() {
    setAccepting(true);
    setError("");
    try {
      await api.post("organizations/invitations/accept/", { token });
      await refreshOrganizations();
      setAccepted(true);
    } catch (err) {
      setError(getPublicErrorMessage(err, "Não foi possível aceitar o convite agora. Tente de novo."));
      void preview.refetch();
    } finally {
      setAccepting(false);
    }
  }

  async function switchAccount() {
    await logout();
    router.replace(`/login?next=${encodeURIComponent(invitePath)}`);
  }

  const data = preview.data;
  const loading = authLoading || preview.isLoading;

  return (
    <main className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between gap-3 px-4 pt-4 sm:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 rounded-xl text-[17px] font-semibold tracking-[-0.02em]"
          aria-label="Elo, ir para o site"
        >
          <span className="grid size-[34px] place-items-center rounded-[11px] bg-foreground text-background">
            <LogoMark className="h-[13px] w-5" />
          </span>
          Elo
        </Link>
        <Link
          href="/"
          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
          Voltar ao site
        </Link>
      </header>

      <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-center px-4 py-10">
        {loading ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Carregando o convite">
            <div className="mx-auto size-14 animate-pulse rounded-2xl bg-secondary" />
            <div className="mx-auto h-7 w-64 animate-pulse rounded-lg bg-secondary" />
            <div className="h-48 animate-pulse rounded-2xl bg-secondary" />
          </div>
        ) : preview.isError || !data ? (
          <EndedCard
            title="Não foi possível abrir o convite"
            text="Verifique sua conexão e tente de novo."
            Icon={AlertTriangle}
            action={
              <button
                type="button"
                onClick={() => preview.refetch()}
                className="inline-flex h-11 items-center rounded-full bg-foreground px-5 text-sm font-medium text-background"
              >
                Tentar de novo
              </button>
            }
          />
        ) : accepted ? (
          <section className="text-center motion-safe:animate-[auth-swap_0.5s_cubic-bezier(.2,.8,.2,1)_both]">
            <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-success-soft text-success">
              <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
            </span>
            <h1 className="mt-5 text-[28px] font-medium leading-tight tracking-[-0.03em]">
              Bem-vindo à equipe de {data.organization_name}
            </h1>
            <p className="mt-2 text-[15px] text-muted-foreground">
              Você entrou como {data.role_label?.toLowerCase()}. A equipe já aparece no seu painel.
            </p>
            <button
              type="button"
              onClick={() => router.replace("/dashboard")}
              className="mt-7 inline-flex h-12 items-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-medium text-background transition hover:opacity-90"
            >
              Ir para o painel <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </section>
        ) : data.status !== "pending" ? (
          <EndedCard
            {...ENDED[data.status]}
            hint={data.invited_by ? `Quem convidou: ${data.invited_by}` : undefined}
            action={
              <Link
                href={isAuthenticated ? "/dashboard" : "/login"}
                className="inline-flex h-11 items-center rounded-full border border-border bg-card px-5 text-sm font-medium transition hover:bg-secondary"
              >
                {isAuthenticated ? "Ir para o painel" : "Entrar no Elo"}
              </Link>
            }
          />
        ) : (
          <section className="motion-safe:animate-[auth-swap_0.5s_cubic-bezier(.2,.8,.2,1)_both]">
            <div className="text-center">
              <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary-soft text-primary">
                <UsersRound className="h-7 w-7" aria-hidden="true" />
              </span>
              <p className="mt-5 text-[12px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Convite</p>
              <h1 className="mt-2 text-[clamp(26px,5vw,32px)] font-medium leading-[1.1] tracking-[-0.03em] [text-wrap:balance]">
                {data.invited_by ? `${data.invited_by} convidou você` : "Você foi convidado"} para a equipe de{" "}
                <span className="font-serif italic text-primary">{data.organization_name}</span>
              </h1>
            </div>

            <dl className="mt-7 grid gap-0 overflow-hidden rounded-2xl border border-border bg-card text-sm">
              <Row icon={ShieldCheck} label="Papel">
                <span className="font-medium">{data.role_label}</span>
                {data.role && ROLE_ACCESS[data.role] && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">{ROLE_ACCESS[data.role]}</span>
                )}
              </Row>
              <Row icon={MailCheck} label="Para o e-mail">
                <span className="font-medium">{data.email_masked}</span>
              </Row>
              <Row icon={CalendarClock} label="Válido até">
                <span className="font-medium">{formatDate(data.expires_at)}</span>
              </Row>
            </dl>

            {error && (
              <p role="alert" className="mt-4 rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
                {error}
              </p>
            )}

            <div className="mt-6 grid gap-2.5">
              {!isAuthenticated && signingUp ? (
                <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                  <h2 className="text-[17px] font-medium tracking-[-0.02em]">Crie sua conta</h2>
                  <p className="mb-4 mt-1 text-[13.5px] text-muted-foreground">
                    Sem plano e sem pagamento: você usa o acesso da equipe de {data.organization_name}.
                  </p>
                  <InviteSignupForm token={token} emailMasked={data.email_masked} onCancel={() => setSigningUp(false)} />
                </div>
              ) : !isAuthenticated ? (
                <>
                  <p className="text-center text-[13.5px] text-muted-foreground">
                    Já tem conta no Elo com o e-mail convidado? Entre para aceitar. Se não tem, crie uma agora: você
                    não precisa escolher plano.
                  </p>
                  <Link
                    href={`/login?next=${encodeURIComponent(invitePath)}`}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90"
                  >
                    Entrar para aceitar <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setSigningUp(true)}
                    className="inline-flex h-12 items-center justify-center rounded-full border border-border bg-card text-[15px] font-medium transition hover:bg-secondary"
                  >
                    Criar conta
                  </button>
                </>
              ) : data.matches_current_user ? (
                <button
                  type="button"
                  disabled={accepting}
                  onClick={() => void accept()}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90 disabled:opacity-60"
                >
                  {accepting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
                  Aceitar convite
                </button>
              ) : (
                <>
                  <div className="flex items-start gap-3 rounded-2xl border border-warning/35 bg-warning-soft/60 px-4 py-3 text-[13.5px]">
                    <UserRound className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                    <p>
                      Você está conectado como <strong className="font-semibold">{data.signed_in_as}</strong>, mas
                      este convite é para <strong className="font-semibold">{data.email_masked}</strong>. Saia e entre
                      com a conta do e-mail convidado.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void switchAccount()}
                    className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground text-[15px] font-medium text-background transition hover:opacity-90"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" /> Sair e entrar com outra conta
                  </button>
                </>
              )}
            </div>
            <p className="mt-5 text-center text-xs text-muted-foreground">
              O link é pessoal e vale uma vez. Se você não esperava este convite, pode fechar esta página.
            </p>
          </section>
        )}
      </div>
    </main>
  );
}

function Row({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof ShieldCheck;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 border-b border-border px-4 py-3.5 last:border-b-0">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function EndedCard({
  title,
  text,
  Icon,
  hint,
  action,
}: {
  title: string;
  text: string;
  Icon: typeof XCircle;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="text-center">
      <span className={cn("mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-muted-foreground")}>
        <Icon className="h-7 w-7" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-[26px] font-medium leading-tight tracking-[-0.03em]">{title}</h1>
      <p className="mx-auto mt-2 max-w-[38ch] text-[15px] text-muted-foreground">{text}</p>
      {hint && <p className="mt-3 text-[13px] text-muted-foreground">{hint}</p>}
      {action && <div className="mt-7 flex justify-center">{action}</div>}
    </section>
  );
}
