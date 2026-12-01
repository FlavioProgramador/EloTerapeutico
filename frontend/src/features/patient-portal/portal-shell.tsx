import type { ReactNode } from "react";
import { HeartHandshake } from "lucide-react";

/** Moldura das páginas do portal: mesma identidade das demais páginas públicas. */
export function PortalShell({ clinic, children }: { clinic?: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        <header className="mb-6 flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary">
            <HeartHandshake className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">{clinic || "Seu espaço"}</p>
            <p className="text-sm text-muted-foreground">Portal do paciente</p>
          </div>
        </header>
        {children}
      </div>
    </main>
  );
}
