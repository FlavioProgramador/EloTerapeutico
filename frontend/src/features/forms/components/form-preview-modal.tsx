"use client";

import { useState } from "react";
import { toast } from "sonner";

import { Modal } from "@/components/ui/modal";
import { PublicForm } from "@/features/communications/public/public-form";

import { previewFields, toEditor } from "../form-model";
import type { TherapeuticForm } from "../types";

/** O formulário como o paciente vê, sem enviar nada. */
export function FormPreviewModal({ form, clinicName, onClose }: { form: TherapeuticForm; clinicName?: string; onClose: () => void }) {
  const [round, setRound] = useState(0);
  return (
    <Modal isOpen onClose={onClose} title={form.name} description="Como o paciente vê. Aqui nada é enviado." className="max-w-md">
      <div className="h-[min(620px,60dvh)] overflow-hidden rounded-2xl border border-border">
        <PublicForm
          key={round}
          embedded
          form={{ name: form.name, description: form.description, fields: previewFields(toEditor(form.fields)) }}
          clinicName={clinicName}
          onSubmit={async () => {
            toast.info("Prévia: nada foi enviado.");
            setRound((value) => value + 1);
            return null;
          }}
        />
      </div>
    </Modal>
  );
}
