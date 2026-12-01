"use client";

import * as React from "react";
import { ImageUp, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 2 * 1024 * 1024;

/**
 * Envio de imagem (foto de perfil ou logo) com prévia, validação local e remoção
 * confirmada. A imagem é servida pelo backend só para o próprio usuário.
 */
export function ImagePicker({
  src,
  alt,
  fallback,
  shape = "circle",
  title,
  hint,
  uploading,
  removing,
  onUpload,
  onRemove,
  removeTitle,
}: {
  src: string | null;
  alt: string;
  fallback: React.ReactNode;
  shape?: "circle" | "rounded";
  title: string;
  hint: string;
  uploading: boolean;
  removing: boolean;
  onUpload: (file: File) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
  removeTitle: string;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  // Guarda qual endereço falhou; uma imagem nova volta a ser tentada.
  const [brokenSrc, setBrokenSrc] = React.useState<string | null>(null);
  const broken = brokenSrc !== null && brokenSrc === src;

  async function handleFile(file: File | undefined) {
    if (!file) return;
    if (!ACCEPTED.includes(file.type)) {
      toast.error("Use uma imagem JPG, PNG ou WebP.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("A imagem deve ter até 2 MB.");
      return;
    }
    try {
      await onUpload(file);
      toast.success("Imagem atualizada.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível enviar a imagem."));
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function handleRemove() {
    const ok = await confirm({ title: removeTitle, confirmLabel: "Remover", tone: "danger" });
    if (!ok) return;
    try {
      await onRemove();
      toast.success("Imagem removida.");
    } catch (error) {
      toast.error(getPublicErrorMessage(error, "Não foi possível remover a imagem."));
    }
  }

  const showImage = Boolean(src) && !broken;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <span
        className={cn(
          "grid size-20 shrink-0 place-items-center overflow-hidden border border-border bg-secondary/60 text-xl font-semibold text-primary",
          shape === "circle" ? "rounded-full" : "rounded-2xl",
        )}
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element -- imagem privada servida pelo BFF
          <img
            src={src ?? undefined}
            alt={alt}
            className={cn("size-full", shape === "circle" ? "object-cover" : "object-contain p-1.5")}
            onError={() => setBrokenSrc(src)}
          />
        ) : (
          fallback
        )}
      </span>
      <div className="min-w-0 space-y-2">
        <div>
          <p className="text-sm font-medium text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground">{hint}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => void handleFile(event.target.files?.[0])}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={uploading}
            leftIcon={<ImageUp className="h-4 w-4" />}
            onClick={() => inputRef.current?.click()}
          >
            {src ? "Trocar imagem" : "Enviar imagem"}
          </Button>
          {src ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-danger"
              isLoading={removing}
              leftIcon={<Trash2 className="h-4 w-4" />}
              onClick={() => void handleRemove()}
            >
              Remover
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
