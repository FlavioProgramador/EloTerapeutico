import { Sparkles } from "lucide-react";

import { LiaLogo } from "@/components/brand/lia-logo";

import { TASK_ICONS } from "./lia-tasks";

export function LiaOrb({ className, thinking = false }: { className?: string; thinking?: boolean }) {
  return <LiaLogo className={className} thinking={thinking} />;
}

export function TaskIcon({
  taskKey,
  className,
}: {
  taskKey?: string;
  className?: string;
}) {
  const Icon = (taskKey && TASK_ICONS[taskKey]) || Sparkles;
  return <Icon className={className} />;
}

export function AmbientGlow() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <span className="lia-glow left-[14%] top-[4%] h-[420px] w-[520px] bg-primary/25" />
      <span className="lia-glow right-[4%] top-[30%] h-[380px] w-[460px] bg-success/20 [animation-duration:24s]" />
      <span className="lia-glow bottom-[-10%] left-[36%] h-[320px] w-[380px] bg-info/10 [animation-duration:28s]" />
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-[5px] border border-b-2 border-border bg-card px-1 font-mono text-[10.5px]">
      {children}
    </kbd>
  );
}

export function CenteredState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <section className="flex flex-1 flex-col items-center justify-center py-10 text-center">
      <LiaOrb className="size-14 opacity-80" />
      <div className="lia-glass mt-6 max-w-md rounded-3xl px-6 py-5">
        <h1 className="flex items-center justify-center gap-2 text-lg font-medium">
          {icon && <span className="text-primary">{icon}</span>}
          {title}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
        {action && <div className="mt-4 flex justify-center">{action}</div>}
      </div>
    </section>
  );
}
