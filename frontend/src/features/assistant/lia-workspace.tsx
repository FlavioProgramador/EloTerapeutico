"use client";

import { useLiaWorkspace } from "./hooks/use-lia-workspace";
import { LiaHistory } from "./lia-history";
import { AccessGate } from "./workspace/access-gate";
import { Composer } from "./workspace/composer";
import { AmbientGlow } from "./workspace/lia-ui";
import { ThreadSection } from "./workspace/thread-section";
import { WelcomeSection } from "./workspace/welcome-section";
import { WorkspaceHeader } from "./workspace/workspace-header";

/** Tela da Lia: só compõe; estado e envio ficam em useLiaWorkspace. */
export function LiaWorkspace() {
  const ws = useLiaWorkspace();
  const { status, historyOpen, setHistoryOpen, conversationId, openConversation, restart } = ws;

  return (
    <div className="relative -mx-4 -my-6 flex h-[calc(100%+3rem)] flex-col overflow-hidden md:-mx-7 md:-my-7 md:h-[calc(100%+3.5rem)]">
      <AmbientGlow />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.035] [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:3px_3px]"
      />

      {status.data?.configured && status.data.allowed && <WorkspaceHeader ws={ws} />}

      <LiaHistory
        open={historyOpen}
        activeId={conversationId}
        onClose={() => setHistoryOpen(false)}
        onOpenConversation={(id) => void openConversation(id)}
        onDeleted={(id) => {
          if (id === conversationId) restart();
        }}
      />

      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-[860px] flex-1 flex-col px-4 md:px-6">
        <AccessGate ws={ws}>
          {!ws.chatting ? <WelcomeSection ws={ws} /> : <ThreadSection ws={ws} />}
          <Composer ws={ws} />
        </AccessGate>
      </div>
    </div>
  );
}
