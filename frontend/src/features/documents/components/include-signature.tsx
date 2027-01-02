"use client";

import Link from "next/link";

import { useMySignature } from "../hooks/use-my-signature";

/** Escolha explícita do profissional: sem marcar, a linha do PDF sai em branco. */
export function IncludeSignature({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const { allowed, loading, query } = useMySignature();
  if (!allowed) return null;
  if (loading) {
    return <p role="status" className="text-xs leading-5 text-muted-foreground">Buscando a sua assinatura…</p>;
  }
  if (!query.data) {
    return (
      <p role="alert" className="text-xs leading-5 text-danger">
        Não foi possível buscar a sua assinatura. Se gerar o PDF agora, a linha sai em branco.{" "}
        <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching} className="font-medium underline underline-offset-2 disabled:opacity-60">
          Tentar de novo
        </button>
      </p>
    );
  }
  if (!query.data.has_signature) {
    return (
      <p className="text-xs leading-5 text-muted-foreground">
        A linha de assinatura sai em branco.{" "}
        <Link href="/dashboard/configuracoes?tab=perfil#assinatura" className="font-medium text-primary underline-offset-2 hover:underline">
          Cadastre a sua assinatura
        </Link>{" "}
        para incluí-la nos documentos.
      </p>
    );
  }
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-sm">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 shrink-0 accent-primary" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Incluir minha assinatura</span>
        <span className="block text-xs text-muted-foreground">Sem marcar, a linha sai em branco no PDF.</span>
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element -- imagem embutida, só do próprio usuário */}
      <img src={query.data.image} alt="" className="h-10 max-w-28 rounded bg-white object-contain px-1.5 py-1" />
    </label>
  );
}
