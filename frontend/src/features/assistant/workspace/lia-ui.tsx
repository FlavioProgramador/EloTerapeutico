import { Sparkles } from "lucide-react";

import { LiaMascot } from "@/components/brand/lia-mascot";

import { TASK_ICONS } from "./lia-tasks";

/** Avatar da Lia na conversa e nos avisos. */
export function LiaAvatar({ className, thinking = false }: { className?: string; thinking?: boolean }) {
  return <LiaMascot className={className} mood={thinking ? "thinking" : "idle"} />;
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
      <LiaAvatar className="size-20" />
      <div className="mt-4 max-w-md rounded-3xl border border-border bg-card px-6 py-5">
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
