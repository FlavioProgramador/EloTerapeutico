"use client";

import Link from "next/link";
import { BarChart3, History, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";

/** Nova conversa, histórico e uso. */
export function WorkspaceHeader({ ws }: { ws: LiaWorkspaceController }) {
  const { chatting, restart, historyOpen, setHistoryOpen } = ws;

  return (
    <div className="relative z-10 flex justify-end gap-2 px-4 pt-4 md:px-7">
      {chatting && (
        <Button
          variant="outline"
          size="sm"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          onClick={restart}
        >
          Nova conversa
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        aria-expanded={historyOpen}
        leftIcon={<History className="h-3.5 w-3.5" />}
        onClick={() => setHistoryOpen((value) => !value)}
      >
        Histórico
      </Button>
      <Link
        href="/dashboard/lia/uso"
        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[13px] font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
        Uso
      </Link>
    </div>
  );
}
