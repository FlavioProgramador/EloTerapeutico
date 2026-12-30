"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  Loader2,
  ListChecks,
  LogOut,
  MapPin,
  PenLine,
  Video,
} from "lucide-react";

import { cn } from "@/lib/utils";

import { PortalBooking, type PortalBookingOffer } from "./portal-booking";
import { PortalShell } from "./portal-shell";
import { PortalTaskCard, type PortalTask } from "./portal-tasks";

interface PortalData {
  clinic_name: string;
  first_name: string;
  appointments: Array<{
    id: number;
    start_time: string;
    therapist: string;
    modality: string;
    modality_display: string;
    status: "scheduled" | "confirmed";
    patient_response: string;
  }>;
  charges: Array<{
    id: number;
    title: string;
    amount: string;
    due_date: string | null;
    is_overdue: boolean;
    can_pay_online: boolean;
  }>;
  documents: Array<{ id: number; title: string; created_at: string }>;
  forms: Array<{ id: number; title: string }>;
  tasks: PortalTask[];
  booking: PortalBookingOffer | null;
  booking_requests: Array<{
    id: number;
    start_time: string;
    therapist: string;
    modality_display: string;
    status: "pending" | "declined";
    decline_reason: string;
  }>;
  signatures: Array<{ id: number; title: string; expires_at: string }>;
}

type ActionKind = "appointment" | "charge" | "document" | "form" | "signature";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const sessionDate = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "2-digit",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});
const shortDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", year: "numeric" });

function firstUpper(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const RESPONSE_LABEL: Record<string, string> = {
  confirmed: "Você confirmou",
  reschedule_requested: "Você pediu para remarcar",
  cancel_requested: "Você avisou que não vai",
};

/** Painel do paciente: o que vem pela frente e o que está pendente. */
export function PortalHome() {
  const router = useRouter();
  const [data, setData] = useState<PortalData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string>("");
  const [actionError, setActionError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/portal/me", { cache: "no-store" });
      if (response.status === 401) {
        router.replace("/portal?sessao=encerrada");
        return;
      }
      if (!response.ok) throw new Error();
      setData((await response.json()) as PortalData);
    } catch {
      setError("Não foi possível carregar suas informações. Tente de novo em instantes.");
    }
  }, [router]);

  useEffect(() => {
    // A carga só muda o estado quando a resposta chega.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function open(kind: ActionKind, id: number) {
    const key = `${kind}:${id}`;
    setBusy(key);
    setActionError("");
    try {
      const response = await fetch("/api/portal/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id }),
      });
      const payload = (await response.json().catch(() => ({}))) as { path?: string; detail?: string };
      if (response.status === 401) {
        router.replace("/portal?sessao=encerrada");
        return;
      }
      if (!response.ok || !payload.path) throw new Error(payload.detail || "Não foi possível abrir agora.");
      // Caminho relativo do próprio site, devolvido pelo servidor.
      if (!payload.path.startsWith("/comunicacoes/acao/")) throw new Error("Link inválido.");
      window.location.assign(payload.path);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Não foi possível abrir agora.");
      setBusy("");
    }
  }

  async function post(op: "task" | "slots" | "book", body: object): Promise<{ data?: unknown; error?: string }> {
    try {
      const response = await fetch(`/api/portal/${op}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.status === 401) {
        router.replace("/portal?sessao=encerrada");
        return { error: "Sua sessão terminou." };
      }
      const payload = (await response.json().catch(() => ({}))) as { detail?: string };
      if (!response.ok) return { error: payload.detail || "Não foi possível salvar agora. Tente de novo em instantes." };
      return { data: payload };
    } catch {
      return { error: "Sem conexão. O que você escreveu continua aqui: tente de novo." };
    }
  }

  async function answerTask(answer: { id: number; done: boolean; comment: string }): Promise<string> {
    const { error: problem } = await post("task", answer);
    if (!problem) await load();
    return problem ?? "";
  }

  async function logout() {
    await fetch("/api/portal/logout", { method: "POST" }).catch(() => null);
    router.replace("/portal?sessao=encerrada");
  }

  if (error) {
    return (
      <PortalShell>
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </p>
      </PortalShell>
    );
  }
  if (!data) {
    return (
      <PortalShell>
        <div className="grid gap-3" aria-busy="true" aria-label="Carregando">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-28 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      </PortalShell>
    );
  }

  const nothing =
    !data.appointments.length && !data.charges.length && !data.documents.length && !data.forms.length && !data.signatures.length && !data.tasks.length && !data.booking_requests.length;

  return (
    <PortalShell clinic={data.clinic_name}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Olá, {data.first_name}</h1>
        <button
          type="button"
          onClick={() => void logout()}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border px-3.5 text-sm hover:bg-secondary"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sair
        </button>
      </div>

      {actionError ? (
        <p role="alert" className="mb-4 rounded-xl bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          {actionError}
        </p>
      ) : null}

      {nothing ? (
        <p className="mb-4 rounded-2xl border border-dashed border-border bg-card px-5 py-8 text-center text-sm text-muted-foreground">
          Nada pendente por aqui. Quando a clínica marcar uma sessão ou enviar algo para você, aparece nesta página.
        </p>
      ) : null}

      <div className="grid gap-4">
        {data.appointments.length ? (
          <Section icon={<CalendarDays className="h-4 w-4" />} title="Próximas sessões">
            {data.appointments.map((item) => (
              <Row
                key={item.id}
                title={firstUpper(sessionDate.format(new Date(item.start_time)))}
                detail={
                  <>
                    {item.modality === "online" ? (
                      <Video className="inline h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <MapPin className="inline h-3.5 w-3.5" aria-hidden="true" />
                    )}{" "}
                    {item.modality_display} · com {item.therapist}
                    {item.patient_response ? ` · ${RESPONSE_LABEL[item.patient_response] ?? ""}` : ""}
                  </>
                }
                action="Confirmar ou remarcar"
                busy={busy === `appointment:${item.id}`}
                onAction={() => void open("appointment", item.id)}
              />
            ))}
          </Section>
        ) : null}

        {data.booking_requests.length ? (
          <Section icon={<CalendarDays className="h-4 w-4" />} title="Pedidos de horário">
            {data.booking_requests.map((item) => (
              <Row
                key={item.id}
                title={firstUpper(sessionDate.format(new Date(item.start_time)))}
                detail={`${item.modality_display} · com ${item.therapist}`}
                note={
                  item.status === "pending"
                    ? "Aguardando a clínica"
                    : `A clínica não confirmou.${item.decline_reason ? ` Recado: ${item.decline_reason}` : ""}`
                }
                busy={false}
                onAction={() => undefined}
              />
            ))}
          </Section>
        ) : null}

        {data.booking ? (
          <Section icon={<CalendarPlus className="h-4 w-4" />} title="Nova sessão">
            <PortalBooking offer={data.booking} post={post} onBooked={load} />
          </Section>
        ) : null}

        {data.charges.length ? (
          <Section icon={<CreditCard className="h-4 w-4" />} title="Cobranças em aberto">
            {data.charges.map((item) => (
              <Row
                key={item.id}
                title={`${item.title} · ${money.format(Number(item.amount))}`}
                detail={
                  item.due_date ? (
                    <span className={cn(item.is_overdue && "text-danger")}>
                      {item.is_overdue ? "Venceu em " : "Vence em "}
                      {shortDate.format(new Date(`${item.due_date}T12:00:00`))}
                    </span>
                  ) : (
                    "Sem vencimento"
                  )
                }
                action={item.can_pay_online ? "Pagar" : undefined}
                note={item.can_pay_online ? undefined : "Combine o pagamento com a clínica."}
                busy={busy === `charge:${item.id}`}
                onAction={() => void open("charge", item.id)}
              />
            ))}
          </Section>
        ) : null}

        {data.tasks.length ? (
          <Section icon={<ListChecks className="h-4 w-4" />} title="Tarefas">
            {data.tasks.map((task) => (
              <PortalTaskCard key={task.id} task={task} onAnswer={answerTask} />
            ))}
          </Section>
        ) : null}

        {data.signatures.length ? (
          <Section icon={<PenLine className="h-4 w-4" />} title="Documentos para assinar">
            {data.signatures.map((item) => (
              <Row
                key={item.id}
                title={item.title}
                detail={`Assine até ${shortDate.format(new Date(item.expires_at))}`}
                action="Ler e assinar"
                busy={busy === `signature:${item.id}`}
                onAction={() => void open("signature", item.id)}
              />
            ))}
          </Section>
        ) : null}

        {data.forms.length ? (
          <Section icon={<ClipboardList className="h-4 w-4" />} title="Formulários para responder">
            {data.forms.map((item) => (
              <Row
                key={item.id}
                title={item.title}
                action="Responder"
                busy={busy === `form:${item.id}`}
                onAction={() => void open("form", item.id)}
              />
            ))}
          </Section>
        ) : null}

        {data.documents.length ? (
          <Section icon={<FileText className="h-4 w-4" />} title="Documentos">
            {data.documents.map((item) => (
              <Row
                key={item.id}
                title={item.title}
                detail={`Emitido em ${shortDate.format(new Date(item.created_at))}`}
                action="Baixar"
                actionIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
                busy={busy === `document:${item.id}`}
                onAction={() => void open("document", item.id)}
              />
            ))}
          </Section>
        ) : null}
      </div>

      <p className="mt-6 text-center text-xs text-muted-foreground">
        Por segurança, a sessão termina sozinha em algumas horas. Para voltar, peça um novo link.
      </p>
    </PortalShell>
  );
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5" aria-label={title}>
      <h2 className="mb-3 inline-flex items-center gap-2 text-base font-medium">
        <span className="text-primary" aria-hidden="true">
          {icon}
        </span>
        {title}
      </h2>
      <ul className="grid gap-2">{children}</ul>
    </section>
  );
}

function Row({
  title,
  detail,
  action,
  actionIcon,
  note,
  busy,
  onAction,
}: {
  title: string;
  detail?: ReactNode;
  action?: string;
  actionIcon?: ReactNode;
  note?: string;
  busy: boolean;
  onAction: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl bg-background/60 px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {detail ? <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p> : null}
        {note ? <p className="mt-0.5 text-xs text-muted-foreground">{note}</p> : null}
      </div>
      {action ? (
        <button
          type="button"
          onClick={onAction}
          disabled={busy}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : actionIcon}
          {action}
        </button>
      ) : null}
    </li>
  );
}
