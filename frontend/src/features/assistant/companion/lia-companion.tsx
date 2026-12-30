"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { LiaMascot, type LiaMood } from "@/components/brand/lia-mascot";
import { cn } from "@/lib/utils";

import { useLiaWorkspace } from "../hooks/use-lia-workspace";
import { useSuggestions } from "../hooks/use-suggestions";
import { LiaTip } from "./lia-tip";
import { MiniChat } from "./mini-chat";
import { screenFor } from "./screens";
import { useSmallScreen } from "./use-small-screen";

/** A Lia no canto das telas do painel, com uma conversa sobre a tela atual. */
export function LiaCompanion() {
  const pathname = usePathname();
  const view = useSearchParams().get("view");
  const screen = screenFor(pathname, view);
  const ws = useLiaWorkspace({ screen: screen.key });
  const { pending, tips, dismissTip } = useSuggestions();
  const here = pending.filter((item) => item.screen === screen.key);
  const tip = here.find((item) => tips.includes(item.key));
  const [open, setOpen] = useState(false);
  const smallScreen = useSmallScreen();
  const button = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const { inputRef } = ws;

  // No celular a conversa cobre a página: ao trocar de tela, dá lugar a ela.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (open && smallScreen) setOpen(false);
  }

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else if (returnFocus.current) {
      // Depois do commit: no celular o mascote só reaparece com a conversa fechada.
      returnFocus.current = false;
      button.current?.focus();
    }
  }, [open, inputRef]);

  function close() {
    returnFocus.current = true;
    setOpen(false);
  }

  const lastActions = ws.messages[ws.messages.length - 1]?.actions;
  const mood: LiaMood = ws.sending
    ? "thinking"
    : lastActions?.some((action) => action.status === "done")
      ? "happy"
      : "idle";

  return (
    <>
      {open && <MiniChat ws={ws} screen={screen} suggestions={here.filter((item) => item.prompt)} mood={mood} modal={smallScreen} onClose={close} />}
      {!open && tip && (
        <LiaTip
          tip={tip}
          onClose={() => {
            dismissTip(tip.key);
            button.current?.focus();
          }}
          onAsk={(prompt) => {
            dismissTip(tip.key);
            setOpen(true);
            void ws.send(prompt);
          }}
        />
      )}
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="lia-mini-chat"
        aria-label={open ? "Fechar a conversa com a Lia" : "Falar com a Lia"}
        title={open ? undefined : "Falar com a Lia"}
        onClick={() => (open ? close() : setOpen(true))}
        className={cn(
          "absolute bottom-4 right-4 z-30 rounded-[28px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden md:right-6",
          open && "max-sm:hidden",
        )}
      >
        <LiaMascot mood={mood} className="block h-[68px] w-16 drop-shadow-[0_8px_12px_rgba(0,0,0,0.18)]" />
      </button>
    </>
  );
}
