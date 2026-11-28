"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConversationList, type ConversationRow } from "@/components/biblical-ai/conversation-list";
import { listConversationsAction } from "@/server/actions/biblical-ai";

/**
 * Conversation history, opened from the chat. Loaded fresh each time it opens (so a conversation started a moment ago
 * is there); open, rename or delete from it. Only the member's own conversations are listed.
 */
export function HistoryPanel({ open, onOpenChange, currentId }: { open: boolean; onOpenChange: (open: boolean) => void; currentId: string | null }) {
  const [rows, setRows] = useState<ConversationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setRows(null);
    setError(null);
    listConversationsAction()
      .then((r) => {
        if (!live) return;
        if (r.ok) setRows(r.conversations);
        else setError(r.error);
      })
      .catch(() => live && setError("Couldn't load your conversations. Check your connection."));
    return () => {
      live = false;
    };
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent side="bottom" data-testid="biblical-ai-history-panel">
        <DialogHeader>
          <DialogTitle>History</DialogTitle>
          <DialogDescription>Your Biblical AI conversations. Open one to continue it.</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm">
            {error}
          </p>
        ) : rows === null ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin text-gold" aria-hidden /> Loading…
          </p>
        ) : (
          <ConversationList key={rows.map((r) => r.id).join(",")} conversations={rows} currentId={currentId} onOpen={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
