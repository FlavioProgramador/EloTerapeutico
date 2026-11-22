import Link from "next/link";
import { ArrowRight, X } from "lucide-react";

/*
 * Atalhos para configurar a conta. Não exibimos "x de y concluídos": o app não
 * tem como saber, de forma confiável, se cada passo foi feito, e um progresso
 * que nunca avança passa a impressão de que algo está quebrado.
 */
const STEPS = [
  {
    title: "Complete seu perfil profissional",
    note: "Telefone e registro no conselho aparecem nos documentos.",
    href: "/dashboard/configuracoes",
  },
  {
    title: "Cadastre o primeiro paciente",
    note: "Com o valor de referência da sessão, para gerar cobranças.",
    href: "/dashboard/patients",
  },
  {
    title: "Conecte o WhatsApp",
    note: "Para enviar lembretes de consulta automaticamente.",
    href: "/dashboard/comunicacoes",
  },
  {
    title: "Revise os modelos de documento",
    note: "Declarações, atestados e relatórios com a sua identidade.",
    href: "/dashboard/documentos",
  },
];

export function FirstSteps({ onDismiss }: { onDismiss: () => void }) {
  return (
    <section
      aria-labelledby="first-steps-title"
      className="rounded-2xl border border-primary/25 bg-primary-soft/40 p-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="first-steps-title" className="text-base font-semibold">
            Primeiros passos
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Alguns ajustes deixam o consultório pronto para o dia a dia.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="h-3.5 w-3.5" />
          Ocultar
        </button>
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2">
        {STEPS.map((step, index) => (
          <li key={step.href}>
            <Link
              href={step.href}
              className="group flex h-full items-start gap-3 rounded-lg border border-border bg-card p-3 transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="flex-1">
                <span className="block text-sm font-medium">{step.title}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{step.note}</span>
              </span>
              <ArrowRight
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
              />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
