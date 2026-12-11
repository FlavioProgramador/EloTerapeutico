"use client";

import { useEffect, useState } from "react";
import { BellRing, CalendarPlus, Check, Copy, ExternalLink, Inbox, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ChipGroup, ChoiceCards, FieldHint, FieldLabel, FormSection, SwitchRow } from "@/components/ui/form-kit";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

import {
  type BookingWindow,
  type OnlineBookingProfile,
  type OnlineBookingProfileInput,
  type OnlineBookingRequest,
  type PublicProfile,
  useDecideOnlineBooking,
  useOnlineBookingInterests,
  useOnlineBookingProfile,
  useOnlineBookingRequests,
  useRemoveOnlineBookingInterest,
  useSaveOnlineBookingProfile,
} from "../hooks/use-online-booking";

const DAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"] as const;
const when = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
type RequestStatus = "pending" | "confirmed" | "declined";

/** Aba "Agendamento online": pedidos que chegam da página pública e a grade que o terapeuta abre. */
export function OnlineBookingPanel() {
  return (
    <section aria-labelledby="online-booking-title" className="grid gap-6">
      <div>
        <h2 id="online-booking-title" className="text-lg font-medium tracking-tight">
          Agendamento online
        </h2>
        <p className="max-w-[66ch] text-sm text-muted-foreground">
          Seus pacientes, e quem ainda vai ser, escolhem um horário livre numa página da clínica. Você decide se cada
          pedido precisa da sua aprovação ou se já entra confirmado na agenda.
        </p>
      </div>
      <RequestsSection />
      <InterestsSection />
      <SettingsSection />
    </section>
  );
}

// --- Pedidos -----------------------------------------------------------------------

function RequestsSection() {
  const [status, setStatus] = useState<RequestStatus>("pending");
  const requests = useOnlineBookingRequests(status);
  const decide = useDecideOnlineBooking();
  const [declining, setDeclining] = useState<OnlineBookingRequest | null>(null);
  const items = requests.data ?? [];

  return (
    <div className="grid gap-3 rounded-3xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-medium">Pedidos</h3>
        <ChipGroup<RequestStatus>
          label="Situação dos pedidos"
          value={status}
          onChange={setStatus}
          options={[
            { value: "pending", label: "Aguardando" },
            { value: "confirmed", label: "Confirmados" },
            { value: "declined", label: "Recusados" },
          ]}
        />
      </div>

      {requests.isLoading ? (
        <div className="grid gap-2" aria-busy="true" aria-label="Carregando pedidos">
          {[0, 1].map((index) => (
            <div key={index} className="h-[86px] animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : requests.isError ? (
        <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 text-sm">
          Não foi possível carregar os pedidos.{" "}
          <button type="button" onClick={() => requests.refetch()} className="font-medium text-primary hover:underline">
            Tentar de novo
          </button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Inbox />}
          title={status === "pending" ? "Nenhum pedido esperando resposta" : "Nada por aqui ainda"}
          description={
            status === "pending"
              ? "Quando alguém escolher um horário na sua página, o pedido aparece aqui e no sino."
              : "Os pedidos respondidos ficam guardados nesta lista."
          }
        />
      ) : (
        <ul className="grid gap-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-start gap-3 rounded-2xl border border-border bg-background/60 px-4 py-3.5"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {when.format(new Date(item.start_time))}{" "}
                  <span className="font-normal text-muted-foreground">· {item.modality_display.toLowerCase()}</span>
                </p>
                <p className="mt-0.5 text-sm">
                  {item.full_name}{" "}
                  <span
                    className={cn(
                      "ml-1 rounded-full px-2 py-0.5 text-[11px]",
                      item.is_known_patient ? "bg-secondary text-muted-foreground" : "bg-primary-soft text-primary",
                    )}
                  >
                    {item.is_known_patient ? "Já é paciente" : "Paciente novo"}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {item.email} · {item.phone}
                  {item.phone_verified ? " (verificado)" : ""} · com {item.therapist_name}
                </p>
                {item.message ? <p className="mt-1 text-xs text-muted-foreground">“{item.message}”</p> : null}
                {item.decline_reason ? (
                  <p className="mt-1 text-xs text-muted-foreground">Motivo: {item.decline_reason}</p>
                ) : null}
              </div>
              {item.status === "pending" ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDeclining(item)}
                    leftIcon={<X className="h-3.5 w-3.5" />}
                    disabled={decide.isPending}
                  >
                    Recusar
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => decide.mutate({ id: item.id, decision: "confirm" })}
                    isLoading={decide.isPending && decide.variables?.id === item.id && decide.variables.decision === "confirm"}
                    leftIcon={<Check className="h-3.5 w-3.5" />}
                  >
                    Confirmar
                  </Button>
                </div>
              ) : (
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs text-muted-foreground">
                  {item.status_display}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <DeclineModal request={declining} onClose={() => setDeclining(null)} />
    </div>
  );
}

function DeclineModal({ request, onClose }: { request: OnlineBookingRequest | null; onClose: () => void }) {
  const decide = useDecideOnlineBooking();
  const [reason, setReason] = useState("");
  if (!request) return null;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Recusar pedido"
      description={`${request.full_name} · ${when.format(new Date(request.start_time))}`}
      className="max-w-md"
    >
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          decide.mutate(
            { id: request.id, decision: "decline", reason },
            {
              onSuccess: () => {
                setReason("");
                onClose();
              },
            },
          );
        }}
      >
        <div className="grid gap-1.5">
          <FieldLabel htmlFor="decline-reason" optional>
            Recado para a pessoa
          </FieldLabel>
          <Textarea
            id="decline-reason"
            maxLength={300}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Ex.: este horário ficou reservado. Escolha outro na página, por favor."
          />
          <FieldHint>Vai no e-mail de resposta. Não escreva nada clínico.</FieldHint>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Voltar
          </Button>
          <Button type="submit" variant="destructive" isLoading={decide.isPending}>
            Recusar pedido
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// --- Configuração --------------------------------------------------------------------

function toInput(profile: OnlineBookingProfile): OnlineBookingProfileInput {
  return {
    is_enabled: profile.is_enabled,
    confirmation_mode: profile.confirmation_mode,
    session_minutes: profile.session_minutes,
    buffer_minutes: profile.buffer_minutes,
    min_notice_hours: profile.min_notice_hours,
    max_days_ahead: profile.max_days_ahead,
    offer_in_person: profile.offer_in_person,
    offer_online: profile.offer_online,
    intro: profile.intro,
    windows: profile.windows.map((window) => ({
      weekday: window.weekday,
      start_time: window.start_time.slice(0, 5),
      end_time: window.end_time.slice(0, 5),
    })),
    public_profile: { ...profile.public_profile, specialties: [...profile.public_profile.specialties] },
  };
}

function SettingsSection() {
  const profile = useOnlineBookingProfile();
  const save = useSaveOnlineBookingProfile();
  const [form, setForm] = useState<OnlineBookingProfileInput | null>(null);

  useEffect(() => {
    // Copia o que veio do servidor para o formulário (uma vez por carga).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (profile.data) setForm(toInput(profile.data));
  }, [profile.data]);

  if (profile.isLoading || (!form && !profile.isError)) {
    return <div className="h-64 animate-pulse rounded-3xl bg-muted" aria-busy="true" aria-label="Carregando configuração" />;
  }
  if (profile.isError || !profile.data || !form) {
    return (
      <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 text-sm">
        Não foi possível carregar a configuração.{" "}
        <button type="button" onClick={() => profile.refetch()} className="font-medium text-primary hover:underline">
          Tentar de novo
        </button>
      </div>
    );
  }
  if (!profile.data.can_offer) {
    return (
      <p className="rounded-2xl border border-dashed border-border bg-card p-4 text-sm text-muted-foreground">
        Só profissionais que atendem abrem a própria agenda online. Os pedidos dos terapeutas da equipe aparecem acima.
      </p>
    );
  }

  const set = <K extends keyof OnlineBookingProfileInput>(key: K, value: OnlineBookingProfileInput[K]) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));
  const publicUrl =
    typeof window !== "undefined" ? `${window.location.origin}${profile.data.public_path}` : profile.data.public_path;

  return (
    <form
      className="grid gap-5 rounded-3xl border border-border bg-card p-4 sm:p-5"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(form);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-medium">Sua página de agendamento</h3>
        {profile.data.is_enabled ? (
          <div className="flex flex-wrap items-center gap-2">
            <code className="max-w-[260px] truncate rounded-lg bg-secondary px-2.5 py-1 text-xs">{publicUrl}</code>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              leftIcon={<Copy className="h-3.5 w-3.5" />}
              onClick={() =>
                navigator.clipboard
                  .writeText(publicUrl)
                  .then(() => toast.success("Link copiado"))
                  .catch(() => toast.error("Não foi possível copiar."))
              }
            >
              Copiar
            </Button>
            <a
              href={profile.data.public_path}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-primary hover:bg-primary-soft"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Abrir
            </a>
          </div>
        ) : null}
      </div>

      <SwitchRow
        checked={form.is_enabled}
        onChange={(value) => set("is_enabled", value)}
        title="Receber agendamentos pela página"
        description="Desligado, sua agenda some da página e ninguém consegue pedir horário."
      />

      <FormSection title="Como os pedidos entram">
        <ChoiceCards
          label="Modo de confirmação"
          value={form.confirmation_mode}
          onChange={(value) => set("confirmation_mode", value)}
          options={[
            {
              value: "manual",
              title: "Eu aprovo cada pedido",
              description: "O horário fica reservado até você confirmar ou recusar aqui.",
            },
            {
              value: "automatic",
              title: "Confirmar sozinho",
              description: "Entra direto na agenda e a pessoa recebe a confirmação por e-mail.",
            },
          ]}
        />
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.offer_in_person}
              onChange={(event) => set("offer_in_person", event.target.checked)}
              className="size-4 accent-[hsl(var(--primary))]"
            />
            Atendo presencial
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.offer_online}
              onChange={(event) => set("offer_online", event.target.checked)}
              className="size-4 accent-[hsl(var(--primary))]"
            />
            Atendo online
          </label>
        </div>
      </FormSection>

      <FormSection title="Regras dos horários">
        <div className="grid gap-3 sm:grid-cols-4">
          <NumberField
            id="booking-session"
            label="Duração (min)"
            value={form.session_minutes}
            min={15}
            max={240}
            onChange={(value) => set("session_minutes", value)}
          />
          <NumberField
            id="booking-buffer"
            label="Intervalo (min)"
            value={form.buffer_minutes}
            min={0}
            max={120}
            onChange={(value) => set("buffer_minutes", value)}
          />
          <NumberField
            id="booking-notice"
            label="Antecedência (h)"
            value={form.min_notice_hours}
            min={0}
            max={720}
            onChange={(value) => set("min_notice_hours", value)}
          />
          <NumberField
            id="booking-ahead"
            label="Até quantos dias"
            value={form.max_days_ahead}
            min={1}
            max={180}
            onChange={(value) => set("max_days_ahead", value)}
          />
        </div>
        <WeeklyWindows windows={form.windows} onChange={(windows) => set("windows", windows)} />
      </FormSection>

      <div className="grid gap-1.5">
        <FieldLabel htmlFor="booking-intro" optional>
          Apresentação na página
        </FieldLabel>
        <Textarea
          id="booking-intro"
          rows={2}
          maxLength={400}
          value={form.intro}
          onChange={(event) => set("intro", event.target.value)}
          placeholder="Ex.: Atendo adultos em psicoterapia individual. A primeira conversa é para nos conhecermos."
        />
      </div>

      <PublicProfileFields
        value={form.public_profile}
        hasPhoto={profile.data.has_photo}
        onChange={(value) => set("public_profile", value)}
      />

      <div className="flex justify-end">
        <Button type="submit" isLoading={save.isPending} leftIcon={<CalendarPlus className="h-4 w-4" />}>
          Salvar
        </Button>
      </div>
    </form>
  );
}

function NumberField({
  id,
  label,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function WeeklyWindows({ windows, onChange }: { windows: BookingWindow[]; onChange: (windows: BookingWindow[]) => void }) {
  const update = (index: number, patch: Partial<BookingWindow>) =>
    onChange(windows.map((window, position) => (position === index ? { ...window, ...patch } : window)));

  return (
    <div className="grid gap-2">
      <p className="text-[13px] font-medium">Horários da semana</p>
      <ul className="grid gap-1.5">
        {DAY_NAMES.map((day, weekday) => {
          const entries = windows.map((window, index) => ({ window, index })).filter((item) => item.window.weekday === weekday);
          return (
            <li key={day} className="flex flex-wrap items-center gap-2 rounded-xl border border-border px-3 py-2">
              <span className="w-20 text-sm">{day}</span>
              {entries.length === 0 ? <span className="text-xs text-muted-foreground">Fechado</span> : null}
              {entries.map(({ window, index }) => (
                <span key={index} className="inline-flex items-center gap-1">
                  <input
                    type="time"
                    aria-label={`${day}: início`}
                    value={window.start_time}
                    onChange={(event) => update(index, { start_time: event.target.value })}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                  <span className="text-xs text-muted-foreground">às</span>
                  <input
                    type="time"
                    aria-label={`${day}: fim`}
                    value={window.end_time}
                    onChange={(event) => update(index, { end_time: event.target.value })}
                    className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={`Tirar faixa de ${day}`}
                    data-hint="Tirar faixa"
                    onClick={() => onChange(windows.filter((_, position) => position !== index))}
                    className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => onChange([...windows, { weekday, start_time: "09:00", end_time: "12:00" }])}
                className="ml-auto inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-primary hover:bg-primary-soft"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Faixa
              </button>
            </li>
          );
        })}
      </ul>
      <FieldHint>Sessões já marcadas e bloqueios da agenda saem automaticamente dos horários oferecidos.</FieldHint>
    </div>
  );
}

// --- Aviso de vaga -----------------------------------------------------------------

const PERIOD_SHORT: Record<string, string> = { any: "qualquer horário", morning: "manhã", afternoon: "tarde", evening: "noite" };

/** Quem pediu aviso de vaga na página. O e-mail sai sozinho quando uma sessão futura é cancelada. */
function InterestsSection() {
  const interests = useOnlineBookingInterests();
  const remove = useRemoveOnlineBookingInterest();
  const items = interests.data ?? [];
  if (interests.isLoading) return <div className="h-24 animate-pulse rounded-3xl bg-muted" aria-busy="true" aria-label="Carregando avisos de vaga" />;
  if (interests.isError) {
    return (
      <div role="alert" className="rounded-2xl border border-danger/30 bg-danger-soft/40 p-4 text-sm">
        Não foi possível carregar os avisos de vaga.{" "}
        <button type="button" onClick={() => interests.refetch()} className="font-medium text-primary hover:underline">
          Tentar de novo
        </button>
      </div>
    );
  }
  return (
    <div className="grid gap-3 rounded-3xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">Esperando vaga</h3>
        <p className="text-xs text-muted-foreground">Quando uma sessão futura é cancelada, quem combina com o horário recebe um e-mail.</p>
      </div>
      {items.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <BellRing className="size-4" aria-hidden="true" /> Ninguém pediu aviso de vaga pela página.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{item.full_name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {[item.email, item.phone, PERIOD_SHORT[item.period], item.therapist_name].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                isLoading={remove.isPending && remove.variables === item.id}
                onClick={() => remove.mutate(item.id)}
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// --- Perfil público ----------------------------------------------------------------

function PublicProfileFields({ value, hasPhoto, onChange }: { value: PublicProfile; hasPhoto: boolean; onChange: (value: PublicProfile) => void }) {
  const set = <K extends keyof PublicProfile>(key: K, next: PublicProfile[K]) => onChange({ ...value, [key]: next });
  return (
    <FormSection title="Como você aparece na página">
      <SwitchRow
        checked={value.is_public}
        onChange={(next) => set("is_public", next)}
        title="Mostrar meu perfil"
        description={
          hasPhoto
            ? "Foto, título, registro, temas e apresentação. Desligado, aparece só o nome."
            : "Título, registro, temas e apresentação. A foto vem do seu perfil de usuário, que ainda não tem uma."
        }
      />
      {value.is_public ? (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="grid gap-1.5 sm:col-span-2">
              <FieldLabel htmlFor="profile-title" optional>
                Título
              </FieldLabel>
              <Input id="profile-title" maxLength={120} value={value.professional_title} onChange={(event) => set("professional_title", event.target.value)} placeholder="Ex.: Psicóloga clínica" />
            </div>
            <div className="grid gap-1.5">
              <FieldLabel htmlFor="profile-council" optional>
                Conselho
              </FieldLabel>
              <Input id="profile-council" maxLength={40} value={value.council_type} onChange={(event) => set("council_type", event.target.value)} placeholder="CRP" />
            </div>
            <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
              <div className="grid gap-1.5">
                <FieldLabel htmlFor="profile-region">Região</FieldLabel>
                <Input id="profile-region" maxLength={20} value={value.council_region} onChange={(event) => set("council_region", event.target.value)} placeholder="05" />
              </div>
              <div className="grid gap-1.5">
                <FieldLabel htmlFor="profile-number">Número</FieldLabel>
                <Input id="profile-number" maxLength={40} value={value.council_number} onChange={(event) => set("council_number", event.target.value)} placeholder="12345" />
              </div>
            </div>
          </div>
          <div className="grid gap-1.5">
            <FieldLabel htmlFor="profile-topics" optional>
              Temas que você atende
            </FieldLabel>
            <Input
              id="profile-topics"
              value={value.specialties.join(", ")}
              onChange={(event) => set("specialties", event.target.value.split(",").map((item) => item.trimStart()).slice(0, 6))}
              placeholder="Ex.: Ansiedade, Luto, Casais"
            />
            <FieldHint>Separe por vírgula. Até 6.</FieldHint>
          </div>
          <div className="grid gap-1.5">
            <FieldLabel htmlFor="profile-bio" optional>
              Sobre você
            </FieldLabel>
            <Textarea id="profile-bio" rows={3} maxLength={800} value={value.bio} onChange={(event) => set("bio", event.target.value)} placeholder="Sua formação, como você trabalha e o que esperar da primeira conversa." />
          </div>
        </div>
      ) : null}
    </FormSection>
  );
}
