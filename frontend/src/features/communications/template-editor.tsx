"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { FieldHint, FieldLabel, FormSection } from "@/components/ui/form-kit";
import { fieldControlClass, fieldTextareaClass } from "@/lib/form-styles";
import { getPublicErrorMessage } from "@/lib/errors/public-error";
import { cn } from "@/lib/utils";
import { communicationChannelLabel } from "./communications.utils";
import {
  CHANNEL_LIMITS,
  OPERATIONAL_FOOTER,
  TEMPLATE_CATEGORY_LABEL,
  TEMPLATE_VARIABLE_GROUPS,
  characterReport,
  insertVariable,
  renderTemplatePreview,
  unknownVariables,
} from "./template-variables";
import { useSaveCommunicationTemplate } from "./use-communications";
import type { CommunicationChannel, CommunicationTemplate } from "./types";

const EDITABLE_CHANNELS: CommunicationChannel[] = ["email", "whatsapp_manual", "whatsapp", "sms", "in_app"];

export function TemplateEditor({
  template,
  onClose,
}: {
  template: CommunicationTemplate | null;
  onClose: () => void;
}) {
  const save = useSaveCommunicationTemplate();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [name, setName] = useState(template?.name ?? "");
  const [channel, setChannel] = useState<CommunicationChannel>(template?.channel ?? "email");
  const [category, setCategory] = useState(template?.category ?? "patient_message");
  const [subject, setSubject] = useState(template?.subject_template ?? "");
  const [body, setBody] = useState(template?.body_template ?? "");
  const [error, setError] = useState<string | null>(null);

  const report = characterReport(body, channel);
  const unknown = unknownVariables(`${subject}\n${body}`);
  const usesSubject = channel === "email" || channel === "in_app";
  const invalid = !name.trim() || !body.trim() || unknown.length > 0 || report.overLimit;

  function addVariable(variable: string) {
    const element = bodyRef.current;
    const result = insertVariable(body, variable, element?.selectionStart ?? body.length, element?.selectionEnd ?? body.length);
    setBody(result.text);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(result.cursor, result.cursor);
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (invalid) return;
    setError(null);
    try {
      await save.mutateAsync({
        id: template?.id,
        payload: {
          name: name.trim(),
          channel,
          category,
          subject_template: usesSubject ? subject : "",
          body_template: body,
        },
      });
      toast.success(template ? "Modelo atualizado." : "Modelo criado.");
      onClose();
    } catch (exc) {
      setError(getPublicErrorMessage(exc, "Não foi possível salvar o modelo. Revise o texto e tente novamente."));
    }
  }

  if (typeof document === "undefined") return null;
  // Portal acima da barra lateral (o Modal comum fica abaixo dela em telas médias).
  return createPortal(
    <div className="relative z-[120]">
    <Modal isOpen onClose={onClose} title={template ? "Editar modelo" : "Novo modelo"} description="Escreva a mensagem uma vez e use em envios e automações." className="max-w-5xl">
      <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <FormSection step={1} title="Identificação">
            <div className="grid gap-1.5">
              <FieldLabel htmlFor="tpl-name" required>Nome do modelo</FieldLabel>
              <input id="tpl-name" className={fieldControlClass} value={name} maxLength={160} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Lembrete com endereço do consultório" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <FieldLabel htmlFor="tpl-channel" required>Canal</FieldLabel>
                <select id="tpl-channel" className={fieldControlClass} value={channel} onChange={(e) => setChannel(e.target.value as CommunicationChannel)}>
                  {EDITABLE_CHANNELS.map((item) => (
                    <option key={item} value={item}>{communicationChannelLabel[item]}</option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <FieldLabel htmlFor="tpl-category" required>Categoria</FieldLabel>
                <select id="tpl-category" className={fieldControlClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                  {Object.entries(TEMPLATE_CATEGORY_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
            </div>
          </FormSection>

          <FormSection step={2} title="Mensagem">
            {usesSubject && (
              <div className="grid gap-1.5">
                <FieldLabel htmlFor="tpl-subject" optional>Assunto</FieldLabel>
                <input id="tpl-subject" className={fieldControlClass} value={subject} maxLength={255} onChange={(e) => setSubject(e.target.value)} placeholder="Ex.: Lembrete da sua sessão" />
              </div>
            )}
            <div className="grid gap-1.5">
              <FieldLabel htmlFor="tpl-body" required>Texto</FieldLabel>
              <textarea id="tpl-body" ref={bodyRef} className={cn(fieldTextareaClass, "min-h-44")} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={unknown.length > 0 || report.overLimit} aria-describedby="tpl-count" placeholder="Olá, {{patient_name}}. ..." />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldHint id="tpl-count" tone={report.overLimit ? "error" : "muted"}>
                  {report.length.toLocaleString("pt-BR")} de {report.max.toLocaleString("pt-BR")} caracteres em {CHANNEL_LIMITS[channel].label}
                  {report.segments ? ` · ${report.segments} SMS` : ""}
                </FieldHint>
                <span className="text-xs text-muted-foreground">Conta com exemplos e rodapé automático</span>
              </div>
              {unknown.length > 0 && (
                <FieldHint tone="error">Variável desconhecida: {unknown.map((item) => `{{${item}}}`).join(", ")}</FieldHint>
              )}
            </div>
            <div className="grid gap-2">
              <p className="text-[13px] font-medium">Inserir variável</p>
              <p className="text-xs text-muted-foreground">Clique para inserir onde está o cursor. Dados clínicos nunca podem ir em mensagens.</p>
              <div className="grid gap-2.5">
                {TEMPLATE_VARIABLE_GROUPS.map((group) => (
                  <div key={group.id} className="flex flex-wrap items-center gap-1.5">
                    <span className="w-full text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground sm:w-28">{group.label}</span>
                    {group.variables.map((variable) => (
                      <button key={variable.name} type="button" onClick={() => addVariable(variable.name)} title={`{{${variable.name}}}`} className="rounded-full border border-border bg-card px-2.5 py-1 text-xs text-foreground transition hover:border-primary hover:bg-primary-soft">
                        {variable.label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </FormSection>
          {error && (
            <p role="alert" className="mt-2 rounded-xl border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
            <Button type="submit" disabled={invalid || save.isPending} leftIcon={save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Save className="h-4 w-4" aria-hidden="true" />}>
              Salvar modelo
            </Button>
          </div>
        </div>

        <aside aria-label="Prévia da mensagem" className="lg:sticky lg:top-0 lg:self-start">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Prévia com dados fictícios</p>
          <div className="rounded-2xl border border-border bg-secondary/40 p-4">
            {usesSubject && subject && <p className="mb-2 text-sm font-semibold text-foreground">{renderTemplatePreview(subject)}</p>}
            <p className="whitespace-pre-wrap text-[13px] leading-6 text-foreground">{body ? renderTemplatePreview(body) : <span className="text-muted-foreground">A prévia aparece aqui enquanto você escreve.</span>}</p>
            {body && channel !== "in_app" && (
              <p className="mt-3 border-t border-dashed border-border pt-3 text-xs text-muted-foreground">{OPERATIONAL_FOOTER}</p>
            )}
          </div>
        </aside>
      </form>
    </Modal>
    </div>,
    document.body,
  );
}
