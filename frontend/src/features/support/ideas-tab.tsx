"use client";

import * as React from "react";
import { ChevronUp, Lightbulb, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ChipGroup } from "@/components/ui/form-kit";
import { Modal } from "@/components/ui/modal";
import { Field, SectionError, SectionSkeleton } from "@/features/settings/components/settings-ui";
import { fieldErrorsFrom, type FieldErrors } from "@/features/settings/field-errors";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { fieldControlClass, fieldSelectClass, fieldTextareaClass } from "@/lib/form-styles";
import { cn } from "@/lib/utils";

import { useIdeaActions, useIdeas, useSimilarIdeas, type Idea, type IdeaFilters, type IdeaPage } from "./support";
import { hasPersonalData } from "./support-rules";

const STATUS_CLASS: Record<Idea["status"], string> = {
  pending: "bg-warning-soft text-warning",
  received: "bg-secondary text-muted-foreground",
  planned: "bg-info-soft text-info",
  developing: "bg-primary-soft text-primary",
  done: "bg-success-soft text-success",
  declined: "bg-secondary text-muted-foreground",
  rejected: "bg-secondary text-muted-foreground",
};

function useDebounced<T>(value: T, delay = 350): T {
  const [current, setCurrent] = React.useState(value);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setCurrent(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return current;
}

export function IdeasTab() {
  const [status, setStatus] = React.useState<IdeaFilters["status"]>("open");
  const [order, setOrder] = React.useState<IdeaFilters["order"]>("votes");
  const [typed, setTyped] = React.useState("");
  const search = useDebounced(typed.trim());
  const [writing, setWriting] = React.useState(false);
  const query = useIdeas({ status, order, search });
  const pages = query.data?.pages ?? [];
  const ideas = pages.flatMap((page) => page.ideas);

  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !pages.length) {
    return (
      <SectionError
        message={getPublicErrorMessage(query.error, "Não foi possível carregar as ideias.")}
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">
          Vote no que faria diferença no seu dia ou conte o que falta. Tudo aparece sem nome e sem clínica.
        </p>
        <Button leftIcon={<Plus className="size-4" />} onClick={() => setWriting(true)}>
          Enviar ideia
        </Button>
      </div>

      {pages[0].mine.length ? <MyIdeas ideas={pages[0].mine} /> : null}

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">Buscar ideias</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" maxLength={80} value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Buscar ideias" className={cn(fieldControlClass, "pl-10")} />
        </label>
        <ChipGroup
          label="Ordem"
          value={order}
          onChange={setOrder}
          options={[
            { value: "votes", label: "Mais votadas" },
            { value: "recent", label: "Mais recentes" },
          ]}
        />
        <label className="w-44">
          <span className="sr-only">Situação</span>
          <select className={fieldSelectClass} value={status} onChange={(event) => setStatus(event.target.value as IdeaFilters["status"])}>
            <option value="open">Em aberto</option>
            <option value="done">Entregues</option>
            <option value="declined">Não seguirão</option>
            <option value="all">Todas</option>
          </select>
        </label>
      </div>

      {ideas.length ? (
        <ul className={cn("grid gap-3 transition-opacity", query.isPlaceholderData && "opacity-60")} aria-busy={query.isPlaceholderData}>
          {ideas.map((idea) => (
            <IdeaCard key={idea.id} idea={idea} />
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Lightbulb />}
          title={search ? "Nenhuma ideia com essas palavras" : "Ainda não há ideias aqui"}
          description="Conte o que faria o Elo funcionar melhor para você."
          action={<Button onClick={() => setWriting(true)}>Enviar ideia</Button>}
        />
      )}
      {query.hasNextPage ? (
        <Button variant="outline" className="justify-self-center" isLoading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          Ver mais
        </Button>
      ) : null}
      {writing ? <IdeaModal areas={pages[0].areas} onClose={() => setWriting(false)} /> : null}
    </>
  );
}

function VoteButton({ idea }: { idea: Idea }) {
  const { vote } = useIdeaActions();
  const label = `${idea.votes} ${idea.votes === 1 ? "voto" : "votos"}`;
  return (
    <button
      type="button"
      aria-pressed={idea.voted}
      aria-label={`${idea.voted ? "Retirar voto" : "Votar"}: ${idea.title}. ${label}`}
      disabled={!idea.can_vote || vote.isPending}
      onClick={() => vote.mutate(idea, { onError: (error) => toast.error(fieldErrorsFrom(error).detail ?? getPublicErrorMessage(error, "Não foi possível votar.")) })}
      className={cn(
        "grid h-16 w-14 shrink-0 content-center justify-items-center rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        idea.voted ? "border-primary bg-primary-soft text-primary" : "border-border text-muted-foreground enabled:hover:border-primary/40 enabled:hover:text-foreground",
        !idea.can_vote && "cursor-default opacity-70",
      )}
    >
      <ChevronUp className="size-4" aria-hidden="true" />
      <span className="text-base font-semibold tabular-nums leading-tight">{idea.votes}</span>
    </button>
  );
}

function StatusBadge({ idea }: { idea: Idea }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_CLASS[idea.status])}>{idea.status_label}</span>;
}

function IdeaCard({ idea }: { idea: Idea }) {
  const [open, setOpen] = React.useState(false);
  const long = idea.body.length > 220;
  return (
    <li className="flex gap-4 rounded-2xl border border-border bg-card p-4">
      <VoteButton idea={idea} />
      <div className="min-w-0 flex-1">
        <h3 className="break-words text-sm font-medium">{idea.title}</h3>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StatusBadge idea={idea} /> {idea.area_label} · {idea.created_on.split("-").reverse().join("/")}
        </p>
        <p className={cn("mt-2 max-w-[70ch] whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground", long && !open && "line-clamp-3")}>{idea.body}</p>
        {long ? (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 text-sm font-medium text-primary hover:underline">
            {open ? "Mostrar menos" : "Ler tudo"}
          </button>
        ) : null}
        {idea.reply ? (
          <p className="mt-3 max-w-[70ch] whitespace-pre-line rounded-xl bg-secondary/60 px-3.5 py-2.5 text-sm">
            <b className="font-medium">Elo: </b>
            {idea.reply}
          </p>
        ) : null}
      </div>
    </li>
  );
}

function MyIdeas({ ideas }: { ideas: Idea[] }) {
  const { withdraw } = useIdeaActions();
  const confirm = useConfirm();
  async function remove(idea: Idea) {
    if (!(await confirm({ title: "Retirar esta ideia?", description: idea.title, confirmLabel: "Retirar", tone: "danger" }))) return;
    try {
      await withdraw.mutateAsync(idea.id);
      toast.success("Ideia retirada.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível retirar."));
    }
  }
  return (
    <section aria-labelledby="my-ideas" className="rounded-2xl border border-dashed border-border p-4">
      <h2 id="my-ideas" className="text-sm font-medium">
        Enviadas por você
      </h2>
      <p className="text-xs text-muted-foreground">Só você vê esta parte. Depois da revisão, a ideia aparece na lista.</p>
      <ul className="mt-2 grid gap-1">
        {ideas.map((idea) => (
          <li key={idea.id} className="flex items-center gap-3 rounded-xl py-1">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">{idea.title}</span>
              {idea.reply ? <span className="block text-xs text-muted-foreground">{idea.reply}</span> : null}
            </span>
            <StatusBadge idea={idea} />
            <button
              type="button"
              aria-label={`Retirar: ${idea.title}`}
              disabled={withdraw.isPending}
              onClick={() => void remove(idea)}
              className="grid size-9 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const PERSONAL_MESSAGE = "Retire CPF, telefone ou e-mail. A ideia fica visível para outras pessoas.";

function IdeaModal({ areas, onClose }: { areas: IdeaPage["areas"]; onClose: () => void }) {
  const { submit } = useIdeaActions();
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [area, setArea] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  // Não procura parecidas com um texto que tenha dado pessoal.
  const search = useDebounced(hasPersonalData(title) ? "" : title.trim().slice(0, 80), 500);
  const similar = useSimilarIdeas(search);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    const local: FieldErrors = {};
    if (title.trim().length < 5) local.title = "Escreva um título com pelo menos 5 letras.";
    if (body.trim().length < 10) local.body = "Conte um pouco mais, com pelo menos 10 letras.";
    if (!area) local.area = "Escolha a área.";
    if (hasPersonalData(title)) local.title = PERSONAL_MESSAGE;
    if (hasPersonalData(body)) local.body = PERSONAL_MESSAGE;
    setErrors(local);
    if (Object.keys(local).length) return;
    try {
      await submit.mutateAsync({ title: title.trim(), body: body.trim(), area });
      toast.success("Ideia enviada. Ela aparece na lista depois da revisão.");
      onClose();
    } catch (error) {
      const fields = fieldErrorsFrom(error);
      setErrors(fields);
      toast.error(fields.detail ?? getPublicErrorMessage(error, "Não foi possível enviar."));
    }
  }

  return (
    <Modal isOpen onClose={onClose} title="Enviar ideia" description="A equipe revisa antes de publicar. Seu nome e o da clínica não aparecem." className="max-w-lg">
      <form onSubmit={(event) => void send(event)} className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <p className="rounded-xl bg-warning-soft px-4 py-3 text-[13px] text-warning">
          Não inclua nome, caso ou qualquer dado de paciente. Outras pessoas vão ler.
        </p>
        <Field label="O que você gostaria?" required error={errors.title}>
          {(props) => <input {...props} maxLength={100} placeholder="Ex.: ver a agenda por sala" className={fieldControlClass} value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        {search && similar.data?.length ? (
          <div className="rounded-xl border border-border p-3">
            <p className="text-xs text-muted-foreground">Já existe algo parecido? Votar ajuda mais que repetir.</p>
            <ul className="mt-2 grid gap-2">
              {similar.data.map((idea) => (
                <li key={idea.id} className="flex items-center gap-3">
                  <VoteButton idea={idea} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="line-clamp-2 break-words">{idea.title}</span>
                    <StatusBadge idea={idea} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <Field label="Área" required error={errors.area}>
          {(props) => (
            <select {...props} className={fieldSelectClass} value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">Selecione</option>
              {areas.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Como isso ajudaria?" required error={errors.body} hint={`${body.length} de 1000`}>
          {(props) => <textarea {...props} maxLength={1000} className={fieldTextareaClass} value={body} onChange={(e) => setBody(e.target.value)} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" isLoading={submit.isPending}>
            Enviar ideia
          </Button>
        </div>
      </form>
    </Modal>
  );
}
