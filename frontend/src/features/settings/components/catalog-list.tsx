"use client";

import * as React from "react";
import { Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

import type { CatalogItem } from "../catalogs";
import { ReadOnlyNotice, SectionError, SectionSkeleton, SettingsCard } from "./settings-ui";

interface Props<T extends CatalogItem> {
  title: string;
  description: string;
  addLabel: string;
  icon: React.ReactNode;
  emptyTitle: string;
  emptyDescription: string;
  query: { data?: T[]; isLoading: boolean; isError: boolean; refetch: () => unknown };
  canManage: boolean;
  leading: (item: T) => React.ReactNode;
  details: (item: T) => React.ReactNode;
  onRemove: (id: number) => Promise<{ deactivated: boolean }>;
  onReactivate: (item: T) => Promise<unknown>;
  editor: (item: T | undefined, close: () => void) => React.ReactNode;
}

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Lista de um cadastro: ativos primeiro, desativados recolhidos, edição em janela. */
export function CatalogList<T extends CatalogItem>(props: Props<T>) {
  const { query, canManage } = props;
  const confirm = useConfirm();
  const [editing, setEditing] = React.useState<T | "new" | null>(null);
  const [showInactive, setShowInactive] = React.useState(false);

  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data) {
    return <SectionError message="Não foi possível carregar o cadastro." onRetry={() => void query.refetch()} />;
  }
  const sorted = [...query.data].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const active = sorted.filter((item) => item.is_active);
  const inactive = sorted.filter((item) => !item.is_active);

  async function remove(item: T) {
    const ok = await confirm({
      title: `Remover ${item.name}?`,
      description: "Se já foi usado, ele só deixa de aparecer. O histórico não muda.",
      confirmLabel: "Remover",
      tone: "danger",
    });
    if (!ok) return;
    try {
      const { deactivated } = await props.onRemove(item.id);
      toast.success(deactivated ? `${item.name} foi desativado.` : `${item.name} foi removido.`);
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível remover."));
    }
  }

  async function reactivate(item: T) {
    try {
      await props.onReactivate(item);
      toast.success(`${item.name} voltou a aparecer.`);
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível reativar."));
    }
  }

  const row = (item: T) => (
    <li key={item.id} className={cn("flex items-center gap-3 py-3", !item.is_active && "opacity-60")}>
      {props.leading(item)}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{item.name}</span>
        <span className="block text-xs text-muted-foreground">{props.details(item)}</span>
      </span>
      {canManage ? (
        item.is_active ? (
          <>
            <button type="button" className={iconButton} aria-label={`Editar ${item.name}`} onClick={() => setEditing(item)}>
              <Pencil className="size-4" />
            </button>
            <button
              type="button"
              className={cn(iconButton, "hover:bg-danger-soft hover:text-danger")}
              aria-label={`Remover ${item.name}`}
              onClick={() => void remove(item)}
            >
              <Trash2 className="size-4" />
            </button>
          </>
        ) : (
          <button type="button" className={iconButton} aria-label={`Reativar ${item.name}`} onClick={() => void reactivate(item)}>
            <RotateCcw className="size-4" />
          </button>
        )
      ) : null}
    </li>
  );

  return (
    <div className="space-y-4">
      {!canManage ? <ReadOnlyNotice>Seu papel permite ver este cadastro, mas não alterar.</ReadOnlyNotice> : null}
      <SettingsCard
        title={props.title}
        description={props.description}
        action={
          canManage ? (
            <Button type="button" size="sm" leftIcon={<Plus className="size-4" />} onClick={() => setEditing("new")}>
              {props.addLabel}
            </Button>
          ) : undefined
        }
      >
        {active.length === 0 ? (
          <EmptyState icon={props.icon} title={props.emptyTitle} description={props.emptyDescription} />
        ) : (
          <ul className="divide-y divide-border">{active.map(row)}</ul>
        )}
        {inactive.length ? (
          <div className="mt-3 border-t border-border pt-3">
            <button
              type="button"
              aria-expanded={showInactive}
              onClick={() => setShowInactive((value) => !value)}
              className="rounded-lg text-sm font-medium text-muted-foreground transition hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {showInactive ? "Ocultar desativados" : `Ver desativados (${inactive.length})`}
            </button>
            {showInactive ? <ul className="divide-y divide-border">{inactive.map(row)}</ul> : null}
          </div>
        ) : null}
      </SettingsCard>
      {editing ? props.editor(editing === "new" ? undefined : editing, () => setEditing(null)) : null}
    </div>
  );
}

const COLORS = ["#7C6FF0", "#3B82F6", "#06B6D4", "#14B8A6", "#22C55E", "#F59E0B", "#F97316", "#EF4444", "#EC4899", "#64748B"];
const COLOR_NAMES = ["Violeta", "Azul", "Ciano", "Turquesa", "Verde", "Âmbar", "Laranja", "Vermelho", "Rosa", "Cinza"];

/** Paleta pronta mais uma cor livre. */
export function ColorPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-[13px] font-medium text-foreground">Cor</span>
      <div role="radiogroup" aria-label="Cor" className="flex flex-wrap items-center gap-2">
        {COLORS.map((color, index) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={value.toUpperCase() === color}
            aria-label={COLOR_NAMES[index]}
            onClick={() => onChange(color)}
            className={cn(
              "size-8 rounded-full ring-offset-2 ring-offset-card transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value.toUpperCase() === color && "ring-2 ring-foreground",
            )}
            style={{ backgroundColor: color }}
          />
        ))}
        <input
          type="color"
          aria-label="Outra cor"
          title="Outra cor"
          value={value}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="h-8 w-10 cursor-pointer rounded-lg border border-border bg-transparent"
        />
      </div>
    </div>
  );
}

export function EditorActions({ saving, onClose, label = "Salvar" }: { saving: boolean; onClose: () => void; label?: string }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Button type="button" variant="ghost" onClick={onClose}>
        Cancelar
      </Button>
      <Button type="submit" isLoading={saving}>
        {label}
      </Button>
    </div>
  );
}
