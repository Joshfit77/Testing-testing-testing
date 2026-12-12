import type { ReactNode } from "react";
import { CrisisHelpLink } from "@/components/common/crisis-help-link";
import { aiNotOpenText, type AiAssistant } from "@/lib/ai/live-gate";
import { cn } from "@/lib/utils";

/**
 * The one unavailable state every AI screen shows while its assistant is unavailable to members (memberAiAvailability in
 * src/server/ai-release.ts), for every plan: the same sentence for each assistant, no offer of Pro, pricing or plans
 * (upgrading would not open it), and no question box. `children` adds what still works on that screen.
 *
 * It also carries the "Need help now?" link to emergency and crisis numbers, so a member is never left without a way to
 * help while the assistants are off. A screen that already shows that link itself passes `helpLink={false}`.
 */
export function AiUnavailable({
  assistant,
  testId = "ai-unavailable",
  className,
  helpLink = true,
  children,
}: {
  assistant: AiAssistant;
  testId?: string;
  className?: string;
  helpLink?: boolean;
  children?: ReactNode;
}) {
  return (
    <p role="status" className={cn("rounded-2xl border border-border bg-card p-5 text-sm", className)} data-testid={testId} data-ai-unavailable={assistant}>
      {aiNotOpenText(assistant)}
      {children ? <> {children}</> : null}
      {helpLink ? <CrisisHelpLink className="mt-3 flex" /> : null}
    </p>
  );
}
