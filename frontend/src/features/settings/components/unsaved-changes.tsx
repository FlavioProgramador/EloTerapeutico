"use client";

import * as React from "react";

import { useConfirm } from "@/components/ui/confirm-dialog";

interface UnsavedContextValue {
  report: (key: string, dirty: boolean) => void;
  hasUnsaved: () => boolean;
  /** Pergunta antes de sair quando há alterações; devolve true se pode seguir. */
  confirmLeave: () => Promise<boolean>;
}

const UnsavedContext = React.createContext<UnsavedContextValue | null>(null);

/**
 * Guarda de alterações não salvas das Configurações: avisa ao trocar de seção,
 * ao clicar em links internos e ao fechar ou recarregar a aba.
 */
export function UnsavedChangesProvider({ children }: { children: React.ReactNode }) {
  const confirm = useConfirm();
  const dirtyKeys = React.useRef(new Set<string>());
  const bypass = React.useRef(false);

  const report = React.useCallback((key: string, dirty: boolean) => {
    if (dirty) dirtyKeys.current.add(key);
    else dirtyKeys.current.delete(key);
  }, []);

  const hasUnsaved = React.useCallback(() => dirtyKeys.current.size > 0, []);

  const confirmLeave = React.useCallback(async () => {
    if (!hasUnsaved()) return true;
    const leave = await confirm({
      title: "Sair sem salvar?",
      description: "Há alterações nesta seção que ainda não foram salvas. Se sair agora, elas serão perdidas.",
      confirmLabel: "Sair sem salvar",
      cancelLabel: "Continuar editando",
      tone: "danger",
    });
    if (leave) dirtyKeys.current.clear();
    return leave;
  }, [confirm, hasUnsaved]);

  React.useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsaved()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    // Links internos (menu lateral, atalhos) passam pela confirmação.
    const onClick = (event: MouseEvent) => {
      if (bypass.current || !hasUnsaved() || event.defaultPrevented) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmLeave().then((leave) => {
        if (!leave) return;
        bypass.current = true;
        anchor.click();
        bypass.current = false;
      });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [confirmLeave, hasUnsaved]);

  const value = React.useMemo(() => ({ report, hasUnsaved, confirmLeave }), [report, hasUnsaved, confirmLeave]);
  return <UnsavedContext.Provider value={value}>{children}</UnsavedContext.Provider>;
}

export function useUnsavedChanges() {
  const context = React.useContext(UnsavedContext);
  if (!context) throw new Error("useUnsavedChanges precisa estar dentro de <UnsavedChangesProvider>.");
  return context;
}

/** Informa ao guarda se o formulário identificado por `key` tem alterações. */
export function useReportDirty(key: string, dirty: boolean) {
  const { report } = useUnsavedChanges();
  React.useEffect(() => {
    report(key, dirty);
    return () => report(key, false);
  }, [key, dirty, report]);
}
