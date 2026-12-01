"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Ban, ChevronDown, Clock, Copy, RefreshCw, Send, UserX, Video } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  useCreateTelemedicineInvitation,
  useRevokeTelemedicineInvitation,
  useSendTelemedicineInvitation,
  useTelemedicineAvailability,
  useTelemedicineRooms,
} from "@/features/telemedicine/hooks/use-telemedicine";
import { cn } from "@/lib/utils";
import { useAppointmentTransition } from "../hooks/use-agenda";
import { SearchInput, StatusBadge, TableShell, Toolbar } from "./agenda-ui";

export function TelemedicinePanel() {
  const [search, setSearch] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const deferredSearch = useDeferredValue(search);
  const { data: page, isLoading } = useTelemedicineRooms({
    search: deferredSearch || undefined,
    page_size: 100,
  });
  const createInvitation = useCreateTelemedicineInvitation();
  const sendInvitation = useSendTelemedicineInvitation();
  const revokeInvitation = useRevokeTelemedicineInvitation();
  const availability = useTelemedicineAvailability();
  const confirm = useConfirm();
  const transition = useAppointmentTransition();
  // Relógio do painel: decide se "Iniciar" já pode ser usado.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  // Enquanto a checagem carrega, os botões ficam liberados; o servidor valida de novo.
  const blocked = availability.data?.available === false;
  const rooms = (page?.results || []).filter(
    (room) =>
      !pendingOnly ||
      ["pending", "available", "waiting"].includes(room.status),
  );
  const grouped = useMemo(() => {
    const map = new Map<string, typeof rooms>();
    rooms.forEach((room) => {
      const key = new Date(room.appointment_start).toDateString();
      map.set(key, [...(map.get(key) || []), room]);
    });
    return Array.from(map.entries());
  }, [rooms]);

  async function createOrRegenerate(roomId: number, hasValidInvitation: boolean) {
    if (
      hasValidInvitation &&
      !(await confirm({
        title: "Gerar um novo convite?",
        description: "O link enviado antes deixa de funcionar na hora. O paciente vai precisar do link novo para entrar.",
        confirmLabel: "Gerar novo convite",
      }))
    ) {
      return;
    }
    createInvitation.mutate(roomId);
  }

  async function sendByEmail(roomId: number, hasValidInvitation: boolean) {
    if (
      hasValidInvitation &&
      !(await confirm({
        title: "Enviar um novo convite por e-mail?",
        description: "O envio cria um link novo e o anterior deixa de funcionar.",
        confirmLabel: "Enviar convite",
      }))
    ) {
      return;
    }
    sendInvitation.mutate({ roomId, channel: "email" });
  }

  async function markMissed(appointmentId: number, patientName: string) {
    if (
      await confirm({
        title: "Marcar falta na agenda?",
        description: `A consulta de ${patientName} fica registrada como falta. Se você cobra faltas, a cobrança segue a regra do financeiro.`,
        confirmLabel: "Marcar falta",
        tone: "danger",
      })
    ) {
      transition.mutate({ id: appointmentId, action: "mark-no-show" });
    }
  }

  async function revoke(roomId: number) {
    if (
      await confirm({
        title: "Revogar o convite?",
        description: "O paciente não conseguirá mais entrar por este link.",
        confirmLabel: "Revogar convite",
        tone: "danger",
      })
    ) {
      revokeInvitation.mutate(roomId);
    }
  }

  return (
    <section className="space-y-4">
      {blocked && availability.data ? <AvailabilityNotice data={availability.data} /> : null}
      <Toolbar>
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Buscar paciente, profissional ou tipo..."
        />
        <button
          type="button"
          onClick={() => setPendingOnly((value) => !value)}
          className={cn(
            "h-9 rounded-md border px-3 text-xs font-semibold",
            pendingOnly
              ? "border-primary bg-primary/10 text-primary"
              : "border-border text-muted-foreground",
          )}
        >
          Aguardando atendimento
        </button>
        <span className="ml-auto text-xs text-muted-foreground">
          {rooms.length} consulta{rooms.length === 1 ? "" : "s"}
        </span>
      </Toolbar>

      {isLoading ? (
        <TableShell loading empty={false} emptyText="">
          {null}
        </TableShell>
      ) : grouped.length === 0 ? (
        <TableShell
          loading={false}
          empty
          emptyText="Nenhuma consulta online encontrada."
        >
          {null}
        </TableShell>
      ) : (
        grouped.map(([dateKey, items]) => {
          const isClosed = closedGroups[dateKey];
          return (
          <div key={dateKey} className="rounded-2xl border border-border bg-card shadow-[0_1px_0_rgba(0,0,0,0.03),0_12px_32px_-24px_rgba(0,0,0,0.28)] overflow-hidden">
            <button
              type="button"
              onClick={() => setClosedGroups(prev => ({ ...prev, [dateKey]: !prev[dateKey] }))}
              className="flex w-full items-center justify-between border-b border-border px-4 py-3 text-left text-sm font-semibold capitalize transition-colors hover:bg-secondary/20"
            >
              <span>
                {new Date(dateKey).toLocaleDateString("pt-BR", {
                  weekday: "long",
                  day: "2-digit",
                  month: "long",
                })}
              </span>
              <ChevronDown className={cn("size-4 text-muted-foreground transition-transform duration-300", isClosed && "-rotate-90")} />
            </button>
            <div className={cn("grid transition-all duration-300 ease-in-out", isClosed ? "grid-rows-[0fr]" : "grid-rows-[1fr]")}>
              <div className="overflow-hidden min-h-0">
                <div className="divide-y divide-border">
                  {items.map((room) => {
                const invitationValid = room.invitation_status.status === "valid";
                const opensAt = room.join_opens_at ? new Date(room.join_opens_at).getTime() : null;
                const notOpenYet = opensAt !== null && now < opensAt;
                const entryClosesAt = room.patient_entry_closes_at
                  ? new Date(room.patient_entry_closes_at)
                  : null;
                const noShow = room.status === "no_show";
                const participantState = noShow
                  ? `Não entrou até ${formatTime(entryClosesAt)}`
                  : room.patient_joined_at
                    ? "Paciente já entrou"
                    : invitationValid
                      ? "Convite válido"
                      : "Sem convite válido";
                return (
                  <div
                    key={room.id}
                    className="flex flex-col gap-3 px-4 py-4 lg:flex-row lg:items-center"
                  >
                    <div className="flex min-w-32 items-center gap-3">
                      <span className="grid size-10 place-items-center rounded-full bg-primary/10 font-semibold text-primary">
                        {room.patient_name.charAt(0)}
                      </span>
                      <div>
                        <strong className="block text-sm">
                          {new Date(room.appointment_start).toLocaleTimeString(
                            "pt-BR",
                            { hour: "2-digit", minute: "2-digit" },
                          )}
                        </strong>
                        <span className="text-xs text-muted-foreground">
                          {room.modality === "hybrid" ? "Híbrida" : "Online"}
                        </span>
                      </div>
                    </div>
                    <div className="flex-1">
                      <strong className="block text-sm">{room.patient_name}</strong>
                      <span className="text-xs text-muted-foreground">
                        {room.therapist_name} · {participantState}
                      </span>
                    </div>
                    {notOpenYet && room.is_accessible ? (
                      <span
                        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary px-2.5 py-0.5 text-xs text-muted-foreground"
                        title={`Entrada do paciente até ${formatTime(entryClosesAt)}`}
                      >
                        <Clock className="size-3" aria-hidden="true" />
                        Abre {formatOpening(opensAt, now)}
                      </span>
                    ) : (
                      <StatusBadge status={room.status} />
                    )}
                    <div className="flex flex-wrap gap-2 lg:justify-end">
                      {noShow && room.appointment_status !== "missed" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={transition.isPending}
                          leftIcon={<UserX className="size-3.5" />}
                          onClick={() => markMissed(room.appointment, room.patient_name)}
                        >
                          Marcar falta
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        title={
                          notOpenYet
                            ? `A sala abre ${formatOpening(opensAt, now)}, 15 minutos antes do horário.`
                            : undefined
                        }
                        disabled={!room.is_accessible || blocked || notOpenYet}
                        leftIcon={<Video className="size-3.5" />}
                        onClick={() =>
                          window.open(
                            `/dashboard/agenda/atendimento-online/${room.id}`,
                            "_blank",
                            "noopener,noreferrer",
                          )
                        }
                      >
                        Iniciar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!room.is_accessible || blocked || sendInvitation.isPending}
                        leftIcon={<Send className="size-3.5" />}
                        onClick={() => sendByEmail(room.id, invitationValid)}
                      >
                        Enviar convite
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!room.is_accessible || blocked || createInvitation.isPending}
                        leftIcon={
                          invitationValid ? (
                            <RefreshCw className="size-3.5" />
                          ) : (
                            <Copy className="size-3.5" />
                          )
                        }
                        onClick={() => createOrRegenerate(room.id, invitationValid)}
                      >
                        {invitationValid ? "Regenerar" : "Gerar e copiar"}
                      </Button>
                      {invitationValid ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={revokeInvitation.isPending}
                          leftIcon={<Ban className="size-3.5" />}
                          onClick={() => revoke(room.id)}
                        >
                          Revogar
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
                </div>
              </div>
            </div>
          </div>
          );
        })
      )}
    </section>
  );
}

/** Explica por que o atendimento online está indisponível e o que fazer. */
function AvailabilityNotice({
  data,
}: {
  data: { reason: string | null; message: string };
}) {
  const canFixHere = data.reason === "organization_disabled";
  const needsAdmin = data.reason === "server_disabled" || data.reason === "provider_not_configured";
  return (
    <div
      role="status"
      className="flex flex-wrap items-start gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-4 py-3 text-[13.5px] text-warning"
    >
      <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">Atendimento online indisponível</p>
        <p className="mt-0.5">{data.message}</p>
        {needsAdmin ? (
          <p className="mt-1 text-foreground/70">
            Enquanto isso, convites e entrada na sala ficam bloqueados. As consultas online continuam na agenda.
          </p>
        ) : null}
      </div>
      {canFixHere ? (
        <Link
          href="/dashboard/configuracoes/atendimento"
          className="shrink-0 self-center rounded-full bg-foreground px-3.5 py-1.5 text-[13px] font-medium text-background hover:opacity-90"
        >
          Abrir configurações
        </Link>
      ) : null}
    </div>
  );
}

function formatTime(date: Date | null) {
  return date ? date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "—";
}

/** "às 08:45" hoje; "26/11 às 08:45" em outro dia. */
function formatOpening(opensAt: number | null, now: number) {
  if (opensAt === null) return "";
  const date = new Date(opensAt);
  const sameDay = new Date(now).toDateString() === date.toDateString();
  const time = formatTime(date);
  return sameDay ? `às ${time}` : `${date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${time}`;
}
