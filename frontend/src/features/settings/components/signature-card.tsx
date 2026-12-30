"use client";

import * as React from "react";
import { ImageUp, PenLine, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { SignaturePad } from "@/components/ui/signature-pad";
import { useMySignature } from "@/features/documents/hooks/use-my-signature";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { isSigned, type SignatureDrawing } from "@/lib/signature-drawing";

import { SectionError, SectionSkeleton, SettingsCard } from "./settings-ui";
import { useReportDirty } from "./unsaved-changes";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 2 * 1024 * 1024;

/** Assinatura do profissional: desenhada ou enviada uma vez, usada só por ele. */
export function SignatureCard() {
  const { allowed, query, save, remove } = useMySignature();
  const confirm = useConfirm();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [drawing, setDrawing] = React.useState<SignatureDrawing | null>(null);
  const [redrawing, setRedrawing] = React.useState(false);
  useReportDirty("signature", isSigned(drawing));

  if (!allowed) return null;
  if (query.isLoading) return <SectionSkeleton />;
  if (query.isError || !query.data) {
    return <SectionError message="Não foi possível carregar a sua assinatura." onRetry={() => void query.refetch()} />;
  }
  const saved = query.data;
  const pad = redrawing || !saved.has_signature;
  const busy = save.isPending || remove.isPending;

  async function store(input: SignatureDrawing | File) {
    try {
      await save.mutateAsync(input);
      setDrawing(null);
      setRedrawing(false);
      toast.success("Assinatura salva.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível salvar a assinatura."));
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function handleFile(file: File | undefined) {
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) return void toast.error("Use uma imagem JPG, PNG ou WebP.");
    if (file.size > MAX_BYTES) return void toast.error("A imagem deve ter até 2 MB.");
    void store(file);
  }

  async function handleRemove() {
    const ok = await confirm({
      title: "Remover a sua assinatura?",
      description: "Os documentos já emitidos não mudam. Nos próximos, a linha sai em branco.",
      confirmLabel: "Remover",
      tone: "danger",
    });
    if (!ok) return;
    try {
      await remove.mutateAsync();
      setDrawing(null);
      setRedrawing(false);
      toast.success("Assinatura removida.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível remover a assinatura."));
    }
  }

  return (
    <SettingsCard
      id="assinatura"
      title="Assinatura"
      description="Só você pode usá-la, nos seus documentos desta clínica, marcando “Incluir minha assinatura” ao gerar o PDF. É a aparência da assinatura, sem certificado digital."
    >
      <div className="max-w-lg space-y-3">
        {pad ? (
          <SignaturePad value={drawing} onChange={setDrawing} label="Quadro da sua assinatura" disabled={busy} />
        ) : (
          <div className="grid h-40 place-items-center rounded-xl border border-border bg-white p-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- imagem embutida, só do próprio usuário */}
            <img src={saved.image} alt="Sua assinatura cadastrada" className="max-h-full max-w-full object-contain" />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {pad ? (
            <>
              <Button type="button" size="sm" disabled={!isSigned(drawing) || busy} isLoading={save.isPending} leftIcon={<Save className="h-4 w-4" />} onClick={() => drawing && void store(drawing)}>
                Salvar assinatura
              </Button>
              {saved.has_signature ? (
                <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setDrawing(null); setRedrawing(false); }}>
                  Cancelar
                </Button>
              ) : null}
            </>
          ) : (
            <Button type="button" variant="outline" size="sm" disabled={busy} leftIcon={<PenLine className="h-4 w-4" />} onClick={() => setRedrawing(true)}>
              Desenhar outra
            </Button>
          )}
          <input ref={fileRef} type="file" accept={ACCEPTED.join(",")} aria-label="Imagem da assinatura" className="sr-only" tabIndex={-1} onChange={(event) => handleFile(event.target.files?.[0])} />
          <Button type="button" variant="outline" size="sm" disabled={busy} leftIcon={<ImageUp className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>
            Enviar imagem
          </Button>
          {saved.has_signature && !pad ? (
            <Button type="button" variant="ghost" size="sm" className="text-danger" disabled={busy} isLoading={remove.isPending} leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => void handleRemove()}>
              Remover
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-muted-foreground">
          Para enviar uma foto, assine em papel branco, sem pauta. JPG, PNG ou WebP, até 2 MB. O fundo é retirado.
        </p>
      </div>
    </SettingsCard>
  );
}
