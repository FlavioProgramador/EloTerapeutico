"use client";

import { useState } from "react";

import type { LiaWorkspaceController } from "../hooks/use-lia-workspace";
import { LiaActionCard } from "../lia-actions";
import { LiaBulkMessages } from "../lia-bulk-messages";
import { thinkingSteps, withNames } from "./chat-rules";
import { LiaDraft } from "./draft-card";
import { ThinkingCard } from "./thinking-card";

/** Conversa: pedidos, respostas, propostas para confirmar e espera. */
export function ThreadSection({ ws }: { ws: LiaWorkspaceController }) {
  const {
    threadRef,
    messages,
    names,
    task,
    sending,
    send,
    conversationId,
    updateAction,
    selectedSources,
    liveSteps,
    loadingConversation,
  } = ws;

  const [bulkBusy, setBulkBusy] = useState(false);

  return (
    <div
      ref={threadRef}
      aria-live="polite"
      className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto py-6"
    >
      {messages.map((message, index) =>
        message.role === "user" ? (
          <p
            key={index}
            className="lia-rise max-w-[78%] self-end whitespace-pre-wrap rounded-[18px] rounded-br-md border border-border bg-secondary px-4 py-2.5 text-sm"
          >
            {message.content}
          </p>
        ) : (
          <div key={index} className="grid gap-2.5">
            {(message.content || !message.actions?.length) && (
              <LiaDraft
                content={withNames(message.content, names, message.streaming)}
                taskTitle={task?.title ?? ""}
                seconds={message.seconds}
                streaming={message.streaming}
                proposal={Boolean(message.actions?.length)}
                disabled={sending}
                showRefinements={
                  index === messages.length - 1 && !message.streaming && !message.actions?.length
                }
                onRefine={(prompt) => void send(prompt)}
              />
            )}
            <div className="pl-[42px] empty:hidden">
              <LiaBulkMessages
                actions={message.actions}
                conversationId={conversationId}
                messageId={message.id}
                busy={bulkBusy}
                onBusyChange={setBulkBusy}
                onChange={(next) => updateAction(index, next)}
              />
            </div>
            {message.actions?.map((action) => (
              <div key={action.id} className="pl-[42px]">
                <LiaActionCard
                  action={action}
                  conversationId={conversationId}
                  messageId={message.id}
                  busy={bulkBusy}
                  onChange={(next) => updateAction(index, next)}
                />
              </div>
            ))}
          </div>
        ),
      )}
      {sending && !messages[messages.length - 1]?.streaming && (
        <ThinkingCard steps={thinkingSteps(selectedSources.length > 0, liveSteps)} live={liveSteps.length > 0} />
      )}
      {loadingConversation && (
        <div className="grid gap-3">
          <div className="h-10 w-2/3 animate-pulse self-end rounded-2xl bg-secondary" />
          <div className="h-28 animate-pulse rounded-2xl bg-secondary" />
        </div>
      )}
    </div>
  );
}
