"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnswerView } from "@/components/biblical-ai/answer-view";
import { HistoryPanel } from "@/components/biblical-ai/history-panel";
import { CreatedStudyCard, DeferredStudyCard } from "@/components/biblical-ai/study-request-card";
import type { ChatMessage } from "@/components/biblical-ai/biblical-ai-chat";
import { CHAT_PATH } from "@/lib/biblical-ai/links";

/**
 * Past conversations while asking isn't available (Biblical AI switched off, not configured, or AI data sharing not
 * allowed): they can still be read, and opened, renamed or deleted from History. Nothing here calls the AI.
 */
export function ReadOnlyConversation({ conversationId, messages }: { conversationId: string | null; messages: ChatMessage[] }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const back = conversationId ? `${CHAT_PATH}?c=${conversationId}` : CHAT_PATH;
  return (
    <div className="space-y-4" data-testid="biblical-ai-read-only">
      <Button type="button" size="sm" variant="ghost" onClick={() => setHistoryOpen(true)} aria-haspopup="dialog" data-testid="biblical-ai-history">
        <History aria-hidden /> History
      </Button>
      <HistoryPanel open={historyOpen} onOpenChange={setHistoryOpen} currentId={conversationId} />
      {messages.length > 0 && (
        <ol className="space-y-4 [overflow-wrap:anywhere]" aria-label="Conversation">
          {messages.map((m, i) => (
            <li key={m.id} className={m.role === "user" ? "ml-8 rounded-2xl bg-gold/10 p-3" : "rounded-2xl border border-border bg-card p-3"}>
              <p className="mb-1 text-xs font-semibold text-muted-foreground">{m.role === "user" ? "You" : "Narrow Gate Biblical AI"}</p>
              {m.role === "assistant" && m.deferred ? (
                <DeferredStudyCard deferred={m.deferred} />
              ) : m.role === "assistant" && m.study ? (
                <CreatedStudyCard study={m.study} />
              ) : m.role === "assistant" && m.answer ? (
                <AnswerView answer={m.answer} passages={m.passages ?? []} back={back} messageId={m.id} question={messages[i - 1]?.content} saved={m.saved} />
              ) : (
                <p className="whitespace-pre-wrap text-body">{m.content}</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
