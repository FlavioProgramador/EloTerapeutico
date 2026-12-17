"use client";

import * as React from "react";
import { AlertTriangle, CircleHelp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fieldControlClass } from "@/lib/form-styles";

/**
 * Substitui window.confirm/window.prompt por um diálogo no visual do app.
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "Arquivar paciente?", tone: "danger" }))) return;
 *
 *   const prompt = usePrompt();
 *   const date = await prompt({ title: "Duplicar evolução", label: "Data", inputType: "date" });
 */

export interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "danger" destaca o botão em vermelho e põe o foco em "Cancelar". */
  tone?: "default" | "danger";
}

export interface PromptOptions extends ConfirmOptions {
  label: string;
  inputType?: "text" | "date";
  defaultValue?: string;
}

type Request =
  | { kind: "confirm"; options: ConfirmOptions; resolve: (value: boolean) => void }
  | { kind: "prompt"; options: PromptOptions; resolve: (value: string | null) => void };

interface ConfirmContextValue {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  prompt: (options: PromptOptions) => Promise<string | null>;
}

const ConfirmContext = React.createContext<ConfirmContextValue | null>(null);

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = React.useState<Request | null>(null);
  const requestRef = React.useRef<Request | null>(null);

  const settle = React.useCallback((accepted: boolean, value?: string) => {
    const current = requestRef.current;
    if (!current) return;
    requestRef.current = null;
    setRequest(null);
    if (current.kind === "confirm") current.resolve(accepted);
    else current.resolve(accepted ? (value ?? "") : null);
  }, []);

  const open = React.useCallback(
    (next: Request) => {
      // Um pedido novo cancela o anterior em vez de deixá-lo pendurado.
      if (requestRef.current) settle(false);
      requestRef.current = next;
      setRequest(next);
    },
    [settle],
  );

  const value = React.useMemo<ConfirmContextValue>(
    () => ({
      confirm: (options) =>
        new Promise<boolean>((resolve) => open({ kind: "confirm", options, resolve })),
      prompt: (options) =>
        new Promise<string | null>((resolve) => open({ kind: "prompt", options, resolve })),
    }),
    [open],
  );

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      {request ? (
        <ConfirmDialog
          key={request.options.title}
          request={request}
          onCancel={() => settle(false)}
          onConfirm={(text) => settle(true, text)}
        />
      ) : null}
    </ConfirmContext.Provider>
  );
}

function useConfirmContext(): ConfirmContextValue {
  const context = React.useContext(ConfirmContext);
  if (!context) {
    throw new Error("useConfirm/usePrompt precisam estar dentro de <ConfirmProvider>.");
  }
  return context;
}

export function useConfirm() {
  return useConfirmContext().confirm;
}

export function usePrompt() {
  return useConfirmContext().prompt;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

function ConfirmDialog({
  request,
  onCancel,
  onConfirm,
}: {
  request: Request;
  onCancel: () => void;
  onConfirm: (value?: string) => void;
}) {
  const { options } = request;
  const danger = options.tone === "danger";
  const isPrompt = request.kind === "prompt";
  const promptOptions = isPrompt ? (request.options as PromptOptions) : null;

  const [text, setText] = React.useState(promptOptions?.defaultValue ?? "");
  const panelRef = React.useRef<HTMLDivElement>(null);
  const cancelRef = React.useRef<HTMLButtonElement>(null);
  const confirmRef = React.useRef<HTMLButtonElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const titleId = React.useId();
  const descriptionId = React.useId();
  const inputId = React.useId();

  React.useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    (isPrompt ? inputRef : danger ? cancelRef : confirmRef).current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus?.();
    };
  }, [danger, isPrompt]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      // Não deixa o Esc fechar também o modal que está por baixo.
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      onCancel();
      return;
    }
    if (event.key !== "Tab" || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isPrompt && !text.trim()) {
      inputRef.current?.focus();
      return;
    }
    onConfirm(isPrompt ? text.trim() : undefined);
  };

  const Icon = danger ? AlertTriangle : CircleHelp;

  return (
    // Acima de qualquer gaveta ou modal (a mais alta usa z-[120]), porque é aberta de dentro deles;
    // abaixo só dos avisos (z-[9999]). O teste ui-dialogs garante a ordem.
    <div className="fixed inset-0 z-[200] flex items-end justify-center p-4 sm:items-center" onKeyDown={handleKeyDown}>
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-sm animate-fade-in"
        onClick={onCancel}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={options.description ? descriptionId : undefined}
        className="relative z-10 w-full max-w-md rounded-2xl border border-border/60 bg-card p-6 shadow-xl animate-scale-in"
      >
        <form onSubmit={submit}>
          <div className="flex items-start gap-4">
            <span
              className={cn(
                "grid size-10 shrink-0 place-items-center rounded-full",
                danger ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
              )}
            >
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <h2 id={titleId} className="text-base font-semibold leading-snug text-text-primary">
                {options.title}
              </h2>
              {options.description ? (
                <div id={descriptionId} className="mt-1.5 text-sm leading-relaxed text-text-secondary">
                  {options.description}
                </div>
              ) : null}
              {promptOptions ? (
                <div className="mt-4 space-y-1.5">
                  <label htmlFor={inputId} className="text-sm font-medium text-text-primary">
                    {promptOptions.label}
                  </label>
                  <input
                    ref={inputRef}
                    id={inputId}
                    type={promptOptions.inputType ?? "text"}
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                    required
                    className={fieldControlClass}
                  />
                </div>
              ) : null}
            </div>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button ref={cancelRef} type="button" variant="outline" onClick={onCancel}>
              {options.cancelLabel ?? "Cancelar"}
            </Button>
            <Button ref={confirmRef} type="submit" variant={danger ? "destructive" : "primary"}>
              {options.confirmLabel ?? "Confirmar"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
