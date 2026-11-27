import {
  Bell,
  CalendarDays,
  ClipboardList,
  CreditCard,
  FileSignature,
  FolderHeart,
  MessageSquareWarning,
  ShieldCheck,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  agenda: CalendarDays,
  patients: UsersRound,
  records: FolderHeart,
  documents: FileSignature,
  financial: Wallet,
  billing: CreditCard,
  communications: MessageSquareWarning,
  forms: ClipboardList,
  security: ShieldCheck,
  system: Bell,
};

/** Tom pela prioridade: só avisos que pedem ação ganham cor de alerta. */
function toneFor(priority?: string) {
  if (priority === "critical") return "bg-danger-soft text-danger";
  if (priority === "high") return "bg-warning-soft text-warning";
  return "bg-primary-soft text-primary";
}

export function NotificationIcon({
  category,
  priority,
  size = "md",
}: {
  category: string;
  priority?: string;
  size?: "sm" | "md";
}) {
  const Icon = ICONS[category] ?? Bell;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full",
        size === "sm" ? "size-8" : "size-9",
        toneFor(priority),
      )}
    >
      <Icon className={size === "sm" ? "size-[15px]" : "size-4"} />
    </span>
  );
}
