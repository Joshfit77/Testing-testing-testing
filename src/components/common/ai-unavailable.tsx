import type { ReactNode } from "react";
import { aiNotOpenText, type AiAssistant } from "@/lib/ai/live-gate";
import { cn } from "@/lib/utils";

/**
 * The one unavailable state every AI screen shows while its assistant is unavailable to members (memberAiAvailability in
 * src/server/ai-release.ts), for every plan: the same sentence for each assistant, no offer of Pro, pricing or plans
 * (upgrading would not open it), and no question box. `children` adds what still works on that screen.
 */
export function AiUnavailable({ assistant, testId = "ai-unavailable", className, children }: { assistant: AiAssistant; testId?: string; className?: string; children?: ReactNode }) {
  return (
    <p role="status" className={cn("rounded-2xl border border-border bg-card p-5 text-sm", className)} data-testid={testId} data-ai-unavailable={assistant}>
      {aiNotOpenText(assistant)}
      {children ? <> {children}</> : null}
    </p>
  );
}
