"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm";
import { ScriptureText } from "@/components/bible/scripture-text";
import { chapterHref } from "@/lib/bible/books";
import { parseReference } from "@/lib/bible/reference";
import { clearBibleAiHistoryAction } from "@/server/actions/bible-helper-history";
import type { TextPart } from "@/lib/bible/red-letter";

export interface HistoryThread {
  id: string;
  /** When the conversation started, already written out for the member (server side, in their time zone). */
  label: string;
  messages: { role: "user" | "assistant"; content: string; citations: { reference: string; text: string; parts?: TextPart[] }[] }[];
}

/**
 * The older Bible study helper's conversations, read-only: no question box, nothing sent anywhere. Cited passages are
 * shown from the verified BSB, as before. The member can still delete all of it (their own rows, through RLS).
 */
export function BibleHelperHistory({ threads }: { threads: HistoryThread[] }) {
  const router = useRouter();
  const [deleted, setDeleted] = useState(false);
  if (deleted || threads.length === 0) return null;
  return (
    <div className="space-y-4" data-testid="bible-helper-history">
      {threads.map((t) => (
        <section key={t.id} aria-label={`Conversation, ${t.label}`} className="space-y-2">
          <h2 className="t-eyebrow text-muted-foreground">{t.label}</h2>
          <ol className="space-y-3">
            {t.messages.map((m, i) => (
              <li key={i} className={m.role === "user" ? "ml-8 rounded-2xl bg-gold/10 p-3" : "mr-2 rounded-2xl border border-border bg-card p-3"}>
                <p className="mb-1 text-xs font-semibold text-muted-foreground">{m.role === "user" ? "You" : "Bible study helper (AI)"}</p>
                <p className="whitespace-pre-wrap text-body">{m.content}</p>
                {m.citations.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-border pt-2">
                    <p className="t-eyebrow text-gold">Passages cited · BSB</p>
                    {m.citations.map((c) => {
                      const r = parseReference(c.reference);
                      return (
                        <div key={c.reference}>
                          {r ? (
                            <Link href={chapterHref(r.bookId, r.chapter, r.verseStart)} className="text-sm font-semibold text-gold-highlight hover:underline">
                              {c.reference}
                            </Link>
                          ) : (
                            <span className="text-sm font-semibold">{c.reference}</span>
                          )}
                          <p className="line-clamp-4 font-serif text-sm text-muted-foreground">
                            <ScriptureText text={c.text} parts={c.parts} />
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      ))}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={async () => {
          if (!(await confirmDialog({ title: "Delete your Bible helper history?", message: "All your questions and answers here will be deleted.", confirmLabel: "Delete", destructive: true }))) return;
          await clearBibleAiHistoryAction();
          setDeleted(true);
          router.refresh();
        }}
      >
        <Trash2 aria-hidden /> Delete history
      </Button>
    </div>
  );
}
