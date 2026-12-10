"use client";

import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Share or copy an activity's stats. What goes out is exactly the text shown (kind, distance, time, pace, date): no
 * route, no start point, no map, no link back to the activity. Nothing is sent unless the member taps a button, and
 * there is no public page or feed for it to appear on.
 */
export function ShareActivity({ text }: { text: string }) {
  const [status, setStatus] = useState<string | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Copied. Paste it wherever you like.");
    } catch {
      setStatus("Couldn't copy from this device. You can select the text above and copy it.");
    }
  }

  async function share() {
    if (typeof navigator.share !== "function") return copy();
    try {
      await navigator.share({ text });
      setStatus(null);
    } catch (err) {
      // Closing the share sheet is not an error worth a message.
      if ((err as { name?: string } | null)?.name === "AbortError") return;
      await copy();
    }
  }

  return (
    <div className="space-y-2" data-testid="activity-share">
      <pre className="whitespace-pre-wrap rounded-xl border border-border bg-elevated p-3 font-sans text-sm" data-testid="activity-share-text">
        {text}
      </pre>
      <p className="text-xs text-muted-foreground" data-testid="activity-share-privacy">
        Only this text is shared. Your route, start point and map are not included.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={share}>
          <Share2 aria-hidden /> Share stats
        </Button>
        <Button type="button" variant="ghost" onClick={copy}>
          <Copy aria-hidden /> Copy
        </Button>
      </div>
      {/* Always mounted, so a screen reader hears the result; it takes no room until there is something to say. */}
      <p className={status ? "text-xs text-muted-foreground" : "sr-only"} role="status" aria-live="polite" data-testid="activity-share-status">
        {status}
      </p>
    </div>
  );
}
