"use client";

import { useEffect, useState, useId } from "react";
import Link from "next/link";
import { CalendarCheck2, FileCheck2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { Patient } from "@/types";
import type { DocumentTemplate, GeneratedDocument } from "../types";
import { PatientCombobox } from "@/features/patients/components/patient-combobox";
import { fieldControlClass } from "@/lib/form-styles";
import { useMySignature } from "../hooks/use-my-signature";
import { IncludeSignature } from "./include-signature";
import { type DocumentSession, usesSession } from "../session-document";

interface Props {
  open: boolean;
  onClose: () => void;
  patients: Patient[];
  templates: DocumentTemplate[];
  initialPatientId?: number;
  /** Sessão da agenda: fixa o paciente e libera os modelos com dados da sessão. */
  session?: DocumentSession;
  submitting?: boolean;
  onCreate: (
    payload: {
      template_public_id: string;
      patient_id: number;
      title?: string;
      local_emissao?: string;
      appointment_id?: number;
    },
    generateNow: boolean,
    includeSignature: boolean,
  ) => Promise<GeneratedDocument | void>;
}

const fieldClass = fieldControlClass;

export function GenerateDocumentModal({
  open,
  onClose,
  patients,
  templates,
  initialPatientId,
  session,
  submitting,
  onCreate,
}: Props) {
  const [patientId, setPatientId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState("");
  const [localEmissao, setLocalEmissao] = useState("");
  const [includeSignature, setIncludeSignature] = useState(false);
  const [error, setError] = useState("");
  const [pendingAction, setPendingAction] = useState<"draft" | "pdf" | null>(null);

  const { loading: signatureLoading } = useMySignature();

  const baseId = useId();
  const templateFieldId = `${baseId}-template`;
  const titleFieldId = `${baseId}-title`;
  const localFieldId = `${baseId}-local`;

  const activeTemplates = templates.filter((template) => template.status === "active");
  // Modelo sem a identificação do profissional não tem linha para assinar.
  const canSign = activeTemplates.find((item) => item.public_id === templateId)?.include_professional_identification ?? false;
  const sessionTemplate = session ? activeTemplates.find(usesSession) : undefined;

  useEffect(() => {
    if (!open) return;
    setPatientId(session ? String(session.patientId) : initialPatientId ? String(initialPatientId) : "");
    // Pela agenda, já vem a declaração que usa a data da sessão.
    setTemplateId(sessionTemplate?.public_id ?? "");
    setTitle(sessionTemplate?.name ?? "");
    setLocalEmissao("");
    setIncludeSignature(false);
    setError("");
    setPendingAction(null);
    // sessionTemplate muda de referência a cada render; o que importa é a sessão aberta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPatientId, open, session?.id, sessionTemplate?.public_id]);

  const submit = async (generateNow: boolean) => {
    if (!patientId || !templateId) {
      setError("Selecione o paciente e o template.");
      return;
    }
    setError("");
    const action = generateNow ? "pdf" : "draft";
    setPendingAction(action);
    try {
      await onCreate(
        {
          patient_id: Number(patientId),
          template_public_id: templateId,
          title,
          local_emissao: localEmissao,
          ...(session ? { appointment_id: session.id } : {}),
        },
        generateNow,
        generateNow && includeSignature && canSign,
      );
    } finally {
      setPendingAction(null);
    }
  };

  const isPending = submitting || pendingAction !== null;
  // Espera saber se há assinatura: o PDF pronto não pode ser gerado de novo.
  const waitsSignature = canSign && signatureLoading;

  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      title="Gerar documento"
      description="Selecione um modelo e revise o rascunho antes de concluir a emissão."
      className="max-w-xl"
    >
      <div className="space-y-4">
        <PatientCombobox
          label="Paciente"
          required
          patients={patients}
          value={patientId}
          disabled={Boolean(session)}
          onChange={(id) => setPatientId(id === undefined ? "" : String(id))}
        />
        {session && (
          <div className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5 text-xs leading-5 text-foreground">
            <CalendarCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <p>
              <span className="font-semibold">Sessão:</span> {session.label}
              {!sessionTemplate && (
                <span className="mt-1 block text-muted-foreground">
                  Nenhum modelo seu usa a data da sessão.{" "}
                  <Link
                    href="/dashboard/documentos?tab=templates&library=true"
                    className="font-medium text-primary underline-offset-2 hover:underline"
                  >
                    Adicione a Declaração de Comparecimento pela biblioteca
                  </Link>
                  .
                </span>
              )}
            </p>
          </div>
        )}
        <div className="space-y-1.5">
          <label htmlFor={templateFieldId} className="block text-xs font-semibold text-foreground">
            Template <span className="text-danger">*</span>
          </label>
          <select
            id={templateFieldId}
            className={fieldClass}
            value={templateId}
            onChange={(event) => {
              const value = event.target.value;
              setTemplateId(value);
              const selected = templates.find(
                (item) => item.public_id === value,
              );
              if (selected && !title) setTitle(selected.name);
            }}
          >
            <option value="">Selecione um template ativo</option>
            {activeTemplates.map((template) => {
              // Sem sessão, um modelo com {{sessao.*}} sairia com a data em branco.
              const needsSession = !session && usesSession(template);
              return (
                <option key={template.public_id} value={template.public_id} disabled={needsSession}>
                  {needsSession ? `${template.name} (emita pela sessão na agenda)` : template.name}
                </option>
              );
            })}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={titleFieldId} className="block text-xs font-semibold text-foreground">
            Título do documento
          </label>
          <input
            id={titleFieldId}
            className={fieldClass}
            value={title}
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Usa o nome do template quando vazio"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={localFieldId} className="block text-xs font-semibold text-foreground">
            Local de emissão
          </label>
          <input
            id={localFieldId}
            className={fieldClass}
            value={localEmissao}
            maxLength={160}
            onChange={(event) => setLocalEmissao(event.target.value)}
            placeholder="Ex.: São Gonçalo/RJ"
          />
        </div>
        {canSign ? <IncludeSignature checked={includeSignature} onChange={setIncludeSignature} /> : null}
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger"
          >
            {error}
          </p>
        )}
        <p className="rounded-lg border border-primary/15 bg-primary/5 px-3 py-2 text-xs leading-5 text-muted-foreground">
          O conteúdo final é salvo como snapshot. Alterações posteriores no
          template não modificam documentos já criados.
        </p>
        <div className="flex flex-col-reverse justify-end gap-2 border-t border-border pt-4 sm:flex-row">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancelar
          </Button>
          <Button
            variant="secondary"
            size="sm"
            isLoading={pendingAction === "draft"}
            disabled={isPending}
            leftIcon={<Save className="h-4 w-4" />}
            onClick={() => submit(false)}
          >
            Salvar rascunho
          </Button>
          <Button
            size="sm"
            isLoading={pendingAction === "pdf"}
            disabled={isPending || waitsSignature}
            leftIcon={<FileCheck2 className="h-4 w-4" />}
            onClick={() => submit(true)}
          >
            Gerar PDF
          </Button>
        </div>
      </div>
    </Modal>
  );
}
