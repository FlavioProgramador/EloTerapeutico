"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { api } from "@/lib/api";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { id: "profile", label: "Cadastro", note: "Dados pessoais, contatos e responsáveis." },
  { id: "agenda", label: "Agenda", note: "Sessões marcadas, realizadas e faltas." },
  { id: "finances", label: "Financeiro", note: "Cobranças e pagamentos." },
  { id: "records", label: "Prontuário", note: "Anamnese, evoluções, metas e formulários." },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

interface Props {
  patient: { id: number; name: string } | null;
  canAccessRecords: boolean;
  onClose: () => void;
}

export function ExportDataModal({ patient, canAccessRecords, onClose }: Props) {
  if (!patient) return null;
  return <ExportDataContent key={patient.id} patient={patient} canAccessRecords={canAccessRecords} onClose={onClose} />;
}

function ExportDataContent({
  patient,
  canAccessRecords,
  onClose,
}: Props & { patient: { id: number; name: string } }) {
  // O prontuário começa desmarcado: quem quer o dado clínico escolhe.
  const [selected, setSelected] = useState<SectionId[]>(["profile", "agenda", "finances"]);
  const options = SECTIONS.filter((section) => section.id !== "records" || canAccessRecords);

  const download = useMutation({
    mutationFn: async () => {
      try {
        return (
          await api.post<Blob>(`patients/${patient.id}/export-data/`, { sections: selected }, { responseType: "blob" })
        ).data;
      } catch (error) {
        throw new Error(getPublicErrorMessage(error, "Não foi possível exportar os dados agora."));
      }
    },
    onSuccess: (blob) => {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `paciente-${patient.id}-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Arquivo baixado.");
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });

  const toggle = (id: SectionId) =>
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <Modal isOpen onClose={onClose} title="Exportar dados" description={`Escolha o que incluir de ${patient.name}.`}>
      <fieldset>
        <legend className="sr-only">O que incluir</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {options.map((section) => {
            const on = selected.includes(section.id);
            return (
              <label
                key={section.id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition focus-within:ring-2 focus-within:ring-ring",
                  on ? "border-primary/50 bg-primary-soft/40" : "border-border hover:bg-secondary/60",
                )}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => toggle(section.id)}
                  className="mt-0.5 size-4 accent-primary"
                />
                <span>
                  <span className="block text-sm font-medium">{section.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{section.note}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <p className="mt-4 text-xs leading-5 text-muted-foreground">
        O ZIP traz uma página para ler e imprimir e um arquivo para importar em outro sistema. Anexos e documentos
        entram só como lista. O download fica registrado na auditoria e nenhuma cópia fica no servidor.
      </p>
      <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          disabled={selected.length === 0}
          isLoading={download.isPending}
          leftIcon={<Download className="size-4" />}
          onClick={() => download.mutate()}
        >
          Baixar arquivo
        </Button>
      </div>
    </Modal>
  );
}
