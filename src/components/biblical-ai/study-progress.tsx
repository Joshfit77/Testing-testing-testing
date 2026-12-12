"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import type { Depth } from "@/lib/biblical-ai/config";
import { cn } from "@/lib/utils";

/**
 * The stages the server reports while it answers (the `status` events from /api/biblical-ai/ask). "sending" is the
 * browser's own first stage, before the server has said anything.
 */
export const STUDY_STAGES = [
  { id: "retrieving", label: "Finding passages in the Berean Standard Bible" },
  { id: "answering", label: "Studying the passages" },
  { id: "checking", label: "Checking every reference and quotation against the BSB" },
  { id: "saving", label: "Saving your study" },
] as const;

export type StageState = "done" | "current" | "waiting";

/**
 * Where each stage stands for a reported status. Stages before the current one are done; an unknown status counts as
 * "answering" (the longest stage), and "sending" has none started yet. Pure, so the order is unit-tested.
 */
export function stageStates(status: string): StageState[] {
  if (status === "sending") return STUDY_STAGES.map(() => "waiting");
  const at = STUDY_STAGES.findIndex((s) => s.id === status);
  const current = at === -1 ? 1 : at;
  return STUDY_STAGES.map((_, i) => (i < current ? "done" : i === current ? "current" : "waiting"));
}

/**
 * How long a deep study usually takes, measured in the Stage E evaluation (21 to 30 seconds). Only deep studies get a
 * time: quick and standard answers have no comparable measurement, so none is promised.
 */
export function expectedWait(depth: Depth): string | null {
  return depth === "deep" ? "Deep studies usually take 20 to 30 seconds." : null;
}

/**
 * Progress while an answer is being prepared: the four stages with the current one marked, and the seconds elapsed.
 * Screen readers hear each stage once through the chat's polite status region (biblical-ai-chat.tsx), so this list is
 * not a live region itself: the seconds counter would be announced every second.
 */
export function StudyProgress({ status, depth, startedAt }: { status: string; depth: Depth; startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const states = stageStates(status);
  const wait = expectedWait(depth);
  return (
    <div className="min-w-0 space-y-2" data-testid="biblical-ai-progress">
      <ol className="space-y-1.5" aria-label="Study progress">
        {STUDY_STAGES.map((stage, i) => {
          const state = states[i]!;
          return (
            <li key={stage.id} className={cn("flex items-start gap-2 text-sm", state === "current" ? "text-foreground" : "text-muted-foreground")} data-state={state} aria-current={state === "current" ? "step" : undefined}>
              <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center" aria-hidden>
                {state === "done" ? <Check className="size-4 text-success" /> : state === "current" ? <Loader2 className="size-4 animate-spin text-gold motion-reduce:animate-none" /> : <span className="size-1.5 rounded-full bg-border" />}
              </span>
              <span>
                {stage.label}
                <span className="sr-only">{state === "done" ? " (done)" : state === "current" ? " (in progress)" : " (waiting)"}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-muted-foreground tabular-nums">
        {seconds} s{wait ? ` · ${wait}` : ""}
      </p>
    </div>
  );
}
