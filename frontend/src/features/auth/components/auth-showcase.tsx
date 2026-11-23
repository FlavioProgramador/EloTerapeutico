import { Check, History, Lock, ShieldCheck } from "lucide-react";

import { cn } from "@/lib/utils";

const glass =
  "rounded-[20px] border border-border bg-card/90 shadow-[0_1px_0_rgba(0,0,0,0.04),0_24px_48px_-28px_rgba(60,30,10,0.45)] backdrop-blur-md";

/** Exemplo ilustrativo da agenda; nomes claramente fictícios. */
const SLOTS = [
  { time: "09:00", initials: "AF", name: "Ana Ficticia", where: "Presencial · Sala 1", status: "Realizada", tone: "bg-success-soft text-success", avatar: "bg-info-soft text-info" },
  { time: "10:30", initials: "BE", name: "Bruno Exemplo", where: "Online", status: "Agora", tone: "bg-foreground text-background", avatar: "bg-primary-soft text-primary", now: true },
  { time: "14:00", initials: "CM", name: "Carla Modelo", where: "Presencial · Sala 2", status: "Sem confirmação", tone: "bg-warning-soft text-warning", avatar: "bg-success-soft text-success" },
];
const BARS = [55, 70, 62, 80, 74, 92];

function rise(delay: number) {
  return {
    className: "motion-safe:animate-[auth-rise_0.8s_cubic-bezier(.2,.8,.2,1)_both]",
    style: { animationDelay: `${delay}s` },
  };
}

/** Painel decorativo da direita (só em telas largas). */
export function AuthShowcase({ children }: { children?: React.ReactNode }) {
  return (
    <aside
      aria-label="Como é o Elo por dentro"
      className="relative isolate hidden min-h-[620px] flex-col justify-between overflow-hidden rounded-[28px] border border-border bg-[radial-gradient(120%_90%_at_85%_10%,hsl(var(--brand)/0.22),transparent_60%),radial-gradient(90%_80%_at_10%_100%,hsl(var(--brand)/0.14),transparent_60%),hsl(var(--secondary))] p-[30px] lg:flex"
    >
      <span
        aria-hidden="true"
        className="absolute -right-36 -top-32 -z-10 size-[520px] rounded-full border border-dashed border-brand/35 motion-safe:animate-[spin_80s_linear_infinite]"
      />
      <span
        aria-hidden="true"
        className="absolute -right-12 -top-8 -z-10 size-[340px] rounded-full border border-dashed border-brand/35 motion-safe:animate-[spin_60s_linear_infinite_reverse]"
      />

      <span
        {...rise(0)}
        className={cn(
          rise(0).className,
          "inline-flex items-center gap-2 self-start rounded-full border border-border bg-card/75 px-3 py-1.5 text-[12.5px] text-muted-foreground backdrop-blur",
        )}
      >
        <i aria-hidden="true" className="size-[7px] rounded-full bg-success shadow-[0_0_0_4px_hsl(var(--success)/0.2)]" />
        Seu consultório, organizado
      </span>

      <div aria-hidden="true" className="relative my-5 min-h-[360px] flex-1">
        {children ?? (
          <>
            <div
              className={cn(glass, "absolute left-0 top-1.5 w-[min(360px,62%)] px-[18px] py-4", rise(0.15).className)}
              style={rise(0.15).style}
            >
              <div className="motion-safe:animate-[auth-drift_9s_1s_ease-in-out_infinite]">
                <p className="flex items-center justify-between text-[13px] font-medium text-muted-foreground">
                  Hoje
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 font-mono text-xs text-primary">3 sessões</span>
                </p>
                <ul className="mt-2">
                  {SLOTS.map((slot) => (
                    <li
                      key={slot.time}
                      className="relative grid grid-cols-[44px_30px_minmax(0,1fr)_auto] items-center gap-2.5 border-t border-border py-2.5 text-[13.5px] first:border-t-0"
                    >
                      {slot.now && (
                        <span className="absolute -left-[18px] top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-brand motion-safe:animate-ping" />
                      )}
                      <time className="font-mono text-[12.5px] text-muted-foreground">{slot.time}</time>
                      <span className={cn("grid size-[30px] place-items-center rounded-full text-xs font-semibold", slot.avatar)}>
                        {slot.initials}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate">{slot.name}</span>
                        <small className="block text-xs text-muted-foreground">{slot.where}</small>
                      </span>
                      <span className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs", slot.tone)}>{slot.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div
              className={cn(glass, "absolute right-0 top-[38%] w-[min(250px,44%)] px-[18px] py-4", rise(0.3).className)}
              style={rise(0.3).style}
            >
              <div className="motion-safe:animate-[auth-drift_11s_1.2s_ease-in-out_infinite_reverse]">
                <p className="text-[13px] font-medium text-muted-foreground">Comparecimento</p>
                <b className="mt-1.5 block text-[32px] font-medium tracking-[-0.04em]">92%</b>
                <small className="text-xs text-muted-foreground">nos últimos 6 meses</small>
                <div className="mt-3 flex h-16 items-end gap-1.5">
                  {BARS.map((height, index) => (
                    <i
                      key={index}
                      className={cn(
                        "block flex-1 origin-bottom rounded-[6px_6px_3px_3px] motion-safe:animate-[grow-bar_0.9s_cubic-bezier(.2,.8,.2,1)_both]",
                        index === BARS.length - 1 ? "bg-brand" : "bg-brand/30",
                      )}
                      style={{ height: `${height}%`, animationDelay: `${0.6 + index * 0.06}s` }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div
              className={cn(glass, "absolute bottom-0 left-[8%] px-4 py-3", rise(0.45).className)}
              style={rise(0.45).style}
            >
              <div className="flex items-center gap-3 motion-safe:animate-[auth-drift_10s_1.4s_ease-in-out_infinite]">
                <span className="grid size-[34px] place-items-center rounded-[11px] bg-success-soft text-success">
                  <Check className="h-4 w-4" />
                </span>
                <span>
                  <b className="block text-sm font-medium">Evolução salva no prontuário</b>
                  <small className="text-xs text-muted-foreground">Ana Ficticia · agora</small>
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      <div {...rise(0.35)}>
        <h2 className="max-w-[18ch] text-[clamp(26px,2.6vw,34px)] font-medium leading-[1.1] tracking-[-0.035em]">
          Menos papel, <em className="font-serif font-normal text-primary">mais presença</em> na sessão.
        </h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {[
            { icon: ShieldCheck, label: "Prontuário criptografado" },
            { icon: Lock, label: "Acesso por profissional" },
            { icon: History, label: "Auditoria de acessos" },
          ].map((item) => (
            <li
              key={item.label}
              className="inline-flex h-[30px] items-center gap-1.5 rounded-full border border-border bg-card/70 px-3 text-[12.5px] text-muted-foreground backdrop-blur"
            >
              <item.icon aria-hidden="true" className="h-3.5 w-3.5" />
              {item.label}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
